import type { Messages } from '@/i18n/types';

export const voiceSchedulePtBR: Messages['voiceSchedule'] = {
  command: {
    name: 'agendadevoz',
    description: 'Toca áudio em um canal de voz em horários agendados',
  },
  add: { name: 'adicionar', description: 'Agenda áudio em canal de voz fixo ou automático' },
  list: { name: 'listar', description: 'Lista os áudios agendados' },
  remove: { name: 'remover', description: 'Remove um áudio agendado' },
  play: { name: 'tocar', description: 'Toca um áudio agendado agora como teste' },
  options: {
    channel: {
      name: 'canal',
      description: 'Canal de voz fixo opcional para entrar (padrão: o canal com mais pessoas)',
    },
    time: {
      name: 'horario',
      description: 'Horários no formato 24 horas HH:MM, separados por vírgula',
    },
    days: {
      name: 'dias',
      description: 'Dias de 1 (segunda) a 7 (domingo), separados por vírgula. Padrão todos os dias',
    },
    timezone: { name: 'fuso', description: 'Nome do fuso horário, ex.: America/Sao_Paulo' },
    audio: {
      name: 'audio',
      description: 'Arquivo de áudio em mp3, ogg ou wav, até 1,5 MB e {maxAudioSeconds} segundos',
    },
    id: { name: 'id', description: 'Número do áudio agendado' },
  },
  replies: {
    scheduled: 'O áudio "{file}" (#{id}) vai tocar em {channel} às {times} ({timezone}).',
    failed: 'Não consegui salvar esse áudio. Tente de novo mais tarde.',
    invalidTime: 'Use um horário como 08:30, no formato 24 horas.',
    invalidDays:
      'Use dias de 1 (segunda) a 7 (domingo), separados por vírgula, ou * para todos os dias.',
    invalidTimezone: 'Use um nome de fuso horário válido, como America/Sao_Paulo.',
    invalidAudio: 'Envie um arquivo mp3, ogg ou wav, de até 1,5 MB.',
    audioTooLarge: 'Esse áudio tem {size} bytes. O limite é {max} bytes.',
    audioTooLong: 'Esse áudio tem {duration} segundos. O limite é {max} segundos.',
    audioDurationUnknown:
      'Não foi possível determinar a duração do áudio. Envie um arquivo válido.',
    noPermission: 'Preciso de Conectar e Falar em {channel}.',
    tooMany: 'Um servidor pode ter no máximo {max} áudios agendados.',
    none: 'Nenhum áudio agendado.',
    listTitle: 'Áudios agendados',
    line: '**#{id}** "{file}", {channel}, {times} ({timezone}), {days}',
    everyDay: 'todo dia',
    removed: 'O áudio "{file}" (#{id}) foi removido.',
    notFound: 'O áudio agendado #{id} não existe.',
    played: 'Tocando "{file}" (#{id}) em {channel}.',
    empty: 'Ninguém está em {channel}, então não entrei.',
    busy: 'Já estou em um canal de voz neste servidor.',
    noChannel: 'Esse canal de voz não existe mais.',
    noAudio: 'O arquivo de áudio do #{id} está faltando.',
    playFailed: 'Não consegui tocar esse áudio. Veja os logs do bot.',
    automaticChannel: 'o canal de voz com mais pessoas',
  },
};
