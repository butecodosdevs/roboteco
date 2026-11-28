import type { Client } from 'discord.js';
import { Counter, collectDefaultMetrics, Gauge, Histogram, Registry } from 'prom-client';
import { isCacheReady } from '@/cache';

// One registry for the process, served at /metrics on the health port. Labels stay low-cardinality:
// command, event, job and plugin names, never server or user IDs.
export const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: 'roboteco_' });

// Seconds. Discord drops an interaction that isn't acknowledged within 3 s.
const latencyBuckets = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10];

export const interactionsTotal = new Counter({
  name: 'roboteco_interactions_total',
  help: 'Interactions handled by the core router, by outcome',
  labelNames: ['kind', 'name', 'outcome'] as const,
  registers: [registry],
});

export const interactionDuration = new Histogram({
  name: 'roboteco_interaction_duration_seconds',
  help: 'Time spent handling an interaction',
  labelNames: ['kind', 'name'] as const,
  buckets: latencyBuckets,
  registers: [registry],
});

export const eventsTotal = new Counter({
  name: 'roboteco_events_total',
  help: 'Discord events delivered to module handlers, by outcome',
  labelNames: ['event', 'handler', 'outcome'] as const,
  registers: [registry],
});

export const eventDuration = new Histogram({
  name: 'roboteco_event_duration_seconds',
  help: 'Time a module handler spent on a Discord event',
  labelNames: ['event', 'handler'] as const,
  buckets: latencyBuckets,
  registers: [registry],
});

export const jobsTotal = new Counter({
  name: 'roboteco_jobs_total',
  help: 'Scheduled job runs: ok, retry (failed, will run again) or failed (gave up)',
  labelNames: ['job', 'outcome'] as const,
  registers: [registry],
});

export const jobDuration = new Histogram({
  name: 'roboteco_job_duration_seconds',
  help: 'Time a scheduled job took to run',
  labelNames: ['job'] as const,
  buckets: [0.05, 0.25, 1, 5, 15, 60],
  registers: [registry],
});

export const gatewayReconnects = new Counter({
  name: 'roboteco_gateway_reconnects_total',
  help: 'Gateway disconnects and resumes',
  labelNames: ['kind'] as const,
  registers: [registry],
});

export const pluginCallsTotal = new Counter({
  name: 'roboteco_plugin_calls_total',
  help: 'Calls into a plugin, by outcome (ok, timeout, crash)',
  labelNames: ['plugin', 'fn', 'outcome'] as const,
  registers: [registry],
});

export const pluginCallDuration = new Histogram({
  name: 'roboteco_plugin_call_duration_seconds',
  help: 'Time a plugin took to answer',
  labelNames: ['plugin', 'fn'] as const,
  buckets: latencyBuckets,
  registers: [registry],
});

export const pluginCapabilityCallsTotal = new Counter({
  name: 'roboteco_plugin_capability_calls_total',
  help: 'Capabilities plugins called, by outcome (ok or the refusal code)',
  labelNames: ['plugin', 'capability', 'outcome'] as const,
  registers: [registry],
});

export const pluginEventsDropped = new Counter({
  name: 'roboteco_plugin_events_dropped_total',
  help: 'Events dropped because a plugin already had a full queue',
  labelNames: ['plugin'] as const,
  registers: [registry],
});

/** Gauges read from the live client at scrape time. Called once, from bootstrap. */
export function watchClient(client: Client): void {
  for (const name of [
    'roboteco_gateway_up',
    'roboteco_gateway_ping_seconds',
    'roboteco_guilds',
    'roboteco_cache_up',
  ]) {
    registry.removeSingleMetric(name);
  }
  new Gauge({
    name: 'roboteco_gateway_up',
    help: '1 when the bot is connected to Discord',
    registers: [registry],
    collect() {
      this.set(client.isReady() ? 1 : 0);
    },
  });
  new Gauge({
    name: 'roboteco_gateway_ping_seconds',
    help: 'Gateway heartbeat round trip',
    registers: [registry],
    collect() {
      // discord.js reports -1 until the first heartbeat is acknowledged.
      if (client.ws.ping >= 0) this.set(client.ws.ping / 1000);
    },
  });
  new Gauge({
    name: 'roboteco_guilds',
    help: 'Servers the bot is in',
    registers: [registry],
    collect() {
      this.set(client.guilds.cache.size);
    },
  });
  new Gauge({
    name: 'roboteco_cache_up',
    help: '1 when Valkey is reachable',
    registers: [registry],
    collect() {
      this.set(isCacheReady() ? 1 : 0);
    },
  });
}
