import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import {
  SlashCommandBuilder,
  SlashCommandSubcommandBuilder,
  SlashCommandSubcommandGroupBuilder,
} from 'discord.js';
import { inArray } from 'drizzle-orm';
import { closeCache } from '@/cache';
import { Command, Job, Module, resolveApp, Subcommand, SubcommandGroup, schedule } from '@/core';
import { handleInteraction } from '@/core/bootstrap';
import { startHttpServer } from '@/core/http';
import { JobRunner } from '@/core/job';
import { registry, watchClient } from '@/core/metrics';
import { closeDb, db, schema } from '@/db';

const jobIds: number[] = [];

after(async () => {
  if (jobIds.length > 0)
    await db.delete(schema.scheduledJobs).where(inArray(schema.scheduledJobs.id, jobIds));
  await closeDb();
  await closeCache();
});

/** A metric line as Prometheus scrapes it, e.g. `name{a="b"} 1`. */
async function sample(name: string, labels: Record<string, string> = {}): Promise<number | null> {
  const text = await registry.metrics();
  const wanted = Object.entries(labels).map(([k, v]) => `${k}="${v}"`);
  for (const line of text.split('\n')) {
    if (!line.startsWith(`${name}{`) && !line.startsWith(`${name} `)) continue;
    if (wanted.every((w) => line.includes(w))) return Number(line.slice(line.lastIndexOf(' ') + 1));
  }
  return null;
}

const fakeClient = {
  isReady: () => true,
  ws: { ping: 42 },
  guilds: { cache: { size: 3 } },
} as any;

test('/metrics serves Prometheus text with process, client and job gauges; /health still works', async () => {
  watchClient(fakeClient);
  const server = startHttpServer(fakeClient, 0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const metrics = await fetch(`http://127.0.0.1:${port}/metrics`);
    assert.equal(metrics.status, 200);
    assert.match(metrics.headers.get('content-type') ?? '', /text\/plain/);
    const body = await metrics.text();
    assert.match(
      body,
      /^roboteco_process_cpu_seconds_total /m,
      'default process metrics, prefixed',
    );
    assert.match(body, /^roboteco_gateway_up 1$/m);
    assert.match(body, /^roboteco_gateway_ping_seconds 0\.042$/m);
    assert.match(body, /^roboteco_guilds 3$/m);
    assert.match(body, /^roboteco_jobs_overdue \d+$/m);

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
  } finally {
    server.close();
  }
});

// The commands, module and jobs here exist only for this file, so the decorators are applied as
// plain calls instead of living in their own *.command.ts files.
const context = {} as ClassDecoratorContext;
const decorate = <T>(
  decorator: (target: never, context: ClassDecoratorContext) => void,
  target: T,
) => {
  decorator(target as never, context);
  return target;
};
const slash = (name: string) => new SlashCommandBuilder().setName(name).setDescription(name);

const ProbeCommand = decorate(
  Command({ data: slash('probe') }),
  class {
    async execute() {}
  },
);
const BoomCommand = decorate(
  Command({ data: slash('boom') }),
  class {
    async execute(): Promise<void> {
      throw new Error('boom');
    }
  },
);
const LeafSubcommand = decorate(
  Subcommand(new SlashCommandSubcommandBuilder().setName('leaf').setDescription('leaf')),
  class {
    async execute() {}
  },
);
const BranchGroup = decorate(
  SubcommandGroup(
    new SlashCommandSubcommandGroupBuilder().setName('branch').setDescription('branch'),
    {
      subcommands: [LeafSubcommand],
    },
  ),
  class {},
);
const TreeCommand = decorate(Command({ data: slash('tree'), groups: [BranchGroup] }), class {});
const ProbeModule = decorate(
  Module({ commands: [ProbeCommand, BoomCommand, TreeCommand] }),
  class {},
);

function chatInput(
  commandName: string,
  group: string | null = null,
  subcommand: string | null = null,
) {
  const replies: unknown[] = [];
  const interaction = {
    id: `i-${commandName}`,
    type: 2,
    guildId: null,
    user: { id: 'u1' },
    locale: 'en-US',
    commandName,
    replied: false,
    deferred: false,
    options: { getSubcommandGroup: () => group, getSubcommand: () => subcommand },
    isChatInputCommand: () => true,
    isAutocomplete: () => false,
    isContextMenuCommand: () => false,
    isMessageComponent: () => false,
    isModalSubmit: () => false,
    isRepliable: () => true,
    inGuild: () => false,
    inCachedGuild: () => false,
    reply: async (payload: unknown) => {
      replies.push(payload);
    },
  };
  return { interaction: interaction as any, replies };
}

test('interactions are counted by command and outcome, and a failure still answers the user', async () => {
  const app = resolveApp(ProbeModule);

  await handleInteraction(app, chatInput('probe').interaction);
  assert.equal(
    await sample('roboteco_interactions_total', { kind: 'command', name: 'probe', outcome: 'ok' }),
    1,
  );

  const boom = chatInput('boom');
  await handleInteraction(app, boom.interaction);
  assert.equal(
    await sample('roboteco_interactions_total', {
      kind: 'command',
      name: 'boom',
      outcome: 'error',
    }),
    1,
  );
  assert.equal(boom.replies.length, 1, 'the user gets the generic error reply');

  assert.ok(
    (await sample('roboteco_interaction_duration_seconds_count', {
      kind: 'command',
      name: 'probe',
    })) === 1,
    'latency is recorded',
  );

  await handleInteraction(app, chatInput('tree', 'branch', 'leaf').interaction);
  assert.equal(
    await sample('roboteco_interactions_total', { name: 'tree branch leaf', outcome: 'ok' }),
    1,
    'a subcommand inside a group is named with its group',
  );

  // Commands the core doesn't own (plugins, custom commands) are left to their own metrics.
  await handleInteraction(app, chatInput('not-ours').interaction);
  assert.equal(await sample('roboteco_interactions_total', { name: 'not-ours' }), null);
});

const OkJob = decorate(
  Job('metrics-probe-ok'),
  class {
    async execute() {}
  },
);
const FailJob = decorate(
  Job('metrics-probe-fail'),
  class {
    async execute(): Promise<void> {
      throw new Error('nope');
    }
  },
);

test('job runs are counted by outcome, and late jobs show up as overdue', async () => {
  const late = await schedule(OkJob, new Date(Date.now() - 5 * 60_000), {});
  jobIds.push(late);
  assert.ok(((await sample('roboteco_jobs_overdue')) ?? 0) >= 1, 'a job 5 minutes late is overdue');

  jobIds.push(await schedule(FailJob, new Date(Date.now() - 1000), {}));
  const runner = new JobRunner();
  runner.register(OkJob);
  runner.register(FailJob);
  await runner.runDue(fakeClient);

  assert.equal(await sample('roboteco_jobs_total', { job: 'metrics-probe-ok', outcome: 'ok' }), 1);
  assert.equal(
    await sample('roboteco_jobs_total', { job: 'metrics-probe-fail', outcome: 'retry' }),
    1,
  );
});
