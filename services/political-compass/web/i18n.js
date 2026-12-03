/**
 * Copy for the two pages, in the repository's two locales.
 *
 * The bot's i18n (`src/i18n`) is a TypeScript module the bundler resolves; these pages
 * are plain files served by the service, so the dictionary has to travel with them.
 * Same two locales, same rule: every user-facing string exists in both.
 */

const enUS = {
  pageTitle: 'Political compass',
  watchTitle: 'Political compass — live',
  noticeEyebrow: 'Political compass',
  noticeTitle: 'Before you start',
  noticeLede:
    '62 statements over 6 pages. Nothing is stored until you accept, and you can stop at any time.',
  noticePoints: [
    ['What is kept', 'your answers, the result, and which server and member the test belongs to.'],
    [
      'Sharing is optional and you can stop',
      'nobody sees anything until you press share, and pressing again ends it. The result is never published on its own.',
    ],
    [
      'Turning it on posts your name and a link to the channel',
      'where you ran the command, and whoever opens the link sees your answers and how long you took on each statement.',
    ],
    ['Nothing leaves this service', 'no answer is sent anywhere but the bot and its own database.'],
    ['You can delete it', '/privacy delete erases the test and kills any link that still exists.'],
  ],
  accept: 'Accept and start',
  continue: 'Continue',
  page: 'Page',
  of: 'of',
  next: 'Save and continue',
  back: 'Back',
  legend: 'Your position',
  statement: 'Statement',
  options: ['Strongly agree', 'Agree', 'Disagree', 'Strongly disagree'],
  finishedTitle: 'Your result',
  shareOn: 'Sharing is on',
  shareOff: 'Sharing is off',
  shareEnable: 'Turn sharing on',
  shareDisable: 'Stop',
  shareOnStatus: 'Sharing is on. Anyone with the link sees your progress live.',
  shareOffStatus:
    'Only you can see this. Turning it on posts your name and a link to the channel.',
  shareEndedStatus: 'Sharing ended. The link no longer works.',
  loading: 'Loading…',
  errorTitle: 'This test could not be opened',
  errors: {
    not_found: 'This link does not exist. Run /political-compass again in Discord.',
    not_your_token:
      'This link is already bound to another browser. Run /political-compass again to reopen it.',
    finished: 'This test is already finished.',
    network: 'Connection failed. Check your internet and try again.',
  },
  quadrants: {
    auth_left: 'Authoritarian left',
    auth_right: 'Authoritarian right',
    lib_left: 'Libertarian left',
    lib_right: 'Libertarian right',
  },
  live: 'Live',
  watchingTitle: 'Watching live',
  endedTitle: 'Sharing ended',
  ended: 'The person taking the test stopped sharing. This link shows nothing now.',
  goneTitle: 'Invalid link',
  gone: 'This link does not exist. It may have been turned off.',
  current: 'Answering now',
  result: 'Result',
  answered: 'answered',
  pageOf: 'page',
};

const ptBR = {
  pageTitle: 'Compasso político',
  watchTitle: 'Compasso político — ao vivo',
  noticeEyebrow: 'Compasso político',
  noticeTitle: 'Antes de começar',
  noticeLede:
    'São 62 afirmações em 6 páginas. Nada é salvo até você aceitar, e você pode parar a qualquer momento.',
  noticePoints: [
    ['O que fica guardado', 'suas respostas, o resultado e a qual servidor e membro o teste pertence.'],
    [
      'Compartilhar é opcional e você pode parar',
      'ninguém vê nada até você apertar o botão de compartilhamento, e apertar de novo encerra. O resultado nunca é publicado sozinho.',
    ],
    [
      'Ao ativar, seu nome e um link vão para o canal',
      'onde você rodou o comando, e quem abrir o link vê suas respostas e quanto tempo você levou em cada afirmação.',
    ],
    ['Nada sai daqui', 'nenhuma resposta é enviada para fora do bot e do banco dele.'],
    ['Dá para apagar', 'o /privacy delete apaga o teste e mata qualquer link que ainda exista.'],
  ],
  accept: 'Aceitar e começar',
  continue: 'Continuar',
  page: 'Página',
  of: 'de',
  next: 'Salvar e continuar',
  back: 'Voltar',
  legend: 'Sua posição',
  statement: 'Afirmação',
  options: ['Concordo totalmente', 'Concordo', 'Discordo', 'Discordo totalmente'],
  finishedTitle: 'Seu resultado',
  shareOn: 'Compartilhamento ativo',
  shareOff: 'Compartilhamento desativado',
  shareEnable: 'Ativar compartilhamento',
  shareDisable: 'Parar',
  shareOnStatus: 'Compartilhamento ativo. Quem tem o link vê seu progresso em tempo real.',
  shareOffStatus: 'Só você está vendo. Ativar publica seu nome e um link no canal do comando.',
  shareEndedStatus: 'Compartilhamento encerrado. O link deixou de funcionar.',
  loading: 'Carregando…',
  errorTitle: 'Não foi possível abrir o teste',
  errors: {
    not_found: 'Este link não existe. Rode /compasso-politico de novo no Discord.',
    not_your_token:
      'Este link já está preso a outro navegador. Rode /compasso-politico de novo para reabrir.',
    finished: 'Este teste já foi concluído.',
    network: 'Falha de conexão. Verifique sua internet e tente de novo.',
  },
  quadrants: {
    auth_left: 'Autoritário de esquerda',
    auth_right: 'Autoritário de direita',
    lib_left: 'Libertário de esquerda',
    lib_right: 'Libertário de direita',
  },
  live: 'Ao vivo',
  watchingTitle: 'Acompanhando ao vivo',
  endedTitle: 'Compartilhamento encerrado',
  ended: 'Quem estava fazendo o teste parou de compartilhar. Este link não mostra mais nada.',
  goneTitle: 'Link inválido',
  gone: 'Este link não existe. Ele pode ter sido desativado.',
  current: 'Respondendo agora',
  result: 'Resultado',
  answered: 'respondidas',
  pageOf: 'página',
};

const copy = { 'en-US': enUS, 'pt-BR': ptBR };

/** The first language the browser asks for that we have, else the repository default. */
export function texts(languages = navigator.languages ?? [navigator.language]) {
  const locale = languages.some((tag) => tag.startsWith('pt')) ? 'pt-BR' : 'en-US';
  // The markup ships one `lang`; the copy follows the browser.
  document.documentElement.lang = locale;
  document.title = locale === 'pt-BR' ? ptBR.pageTitle : enUS.pageTitle;
  return copy[locale];
}

/** The spectator page has its own title. */
export function watchTexts(languages = navigator.languages ?? [navigator.language]) {
  const texts_ = texts(languages);
  document.title = document.documentElement.lang === 'pt-BR' ? ptBR.watchTitle : enUS.watchTitle;
  return texts_;
}
