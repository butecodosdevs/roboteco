import type { Messages } from '@/i18n/types';

export const compassPtBR: Messages['compass'] = {
  command: {
    name: 'compasso-politico',
    description: 'Faz o teste do compasso político e compartilha seu progresso ao vivo',
  },
  linkIntro: 'Este é o seu link privado. Funciona uma vez, só para você:',
  linkNotice:
    'São 62 afirmações em 6 páginas. Um aviso vem antes, e nada é guardado até você aceitar.',
  unavailable:
    'O serviço do compasso político não está respondendo agora. Tente de novo em um minuto.',
  watchShared:
    '{name} ativou o compartilhamento ao vivo do compasso político. Acompanhe em tempo real: {link}',
  someone: 'Alguém',
};
