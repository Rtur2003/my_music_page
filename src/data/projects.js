// Open-source projects shown under Software and listed in llms.txt. Stars,
// language and last push come from GitHub at build time (scripts/sync-repos.js).
export const TRACKS = [
  {
    name: 'AURIS',
    repo: 'Rtur2003/CrownCode',
    url: 'https://hasan-arthur-altuntas.xyz/ai-music-detection',
    stack: 'LightGBM · SHAP · FastAPI',
    tr: 'Bir parçanın yapay zekâyla üretilip üretilmediğini tahmin eden ve kararını açıklayan model.',
    en: 'A model that estimates whether a track was made with AI, and explains why.',
  },
  {
    name: 'FL-MCP',
    repo: 'Rtur2003/FL-MCP',
    url: 'https://hasan-arthur-altuntas.xyz/fl-mcp',
    urlEn: 'https://hasan-arthur-altuntas.xyz/en/fl-mcp',
    stack: 'Python · MCP · FL Studio',
    tr: 'Yapay zekâ asistanlarının FL Studio’da eklentileri dB ve Hz ile yönetmesini, beste yapmasını ve mastering’i hedef LUFS’a getirmesini sağlayan açık kaynak sunucu.',
    en: 'An open-source server that lets AI assistants work in FL Studio: set plugins in dB and Hz, compose, and master to a LUFS target.',
  },
  {
    name: 'ARTEMIS',
    repo: 'Rtur2003/artemis',
    url: 'https://github.com/Rtur2003/artemis',
    stack: 'Android · LLM agents',
    tr: 'Doğal dilde yazılan talimatları Android otomasyonuna çeviren ajan; AndroidWorld kıyaslamasında %99’un üzerinde başarı.',
    en: 'An agent that turns plain-language instructions into Android automation; above 99% on the AndroidWorld benchmark.',
  },
  {
    name: 'AuraSynth',
    repo: 'Rtur2003/Music_With_MY_Hand',
    url: 'https://github.com/Rtur2003/Music_With_MY_Hand',
    stack: 'TypeScript · Web Audio',
    tr: 'Kamera önündeki el hareketleriyle çalınan tarayıcı sentezleyicisi.',
    en: 'A browser synth played with hand movements in front of the camera.',
  },
  {
    name: 'Kognita',
    repo: 'Rtur2003/Kognita',
    url: 'https://github.com/Rtur2003/Kognita',
    stack: 'Python · Desktop',
    tr: 'Bilgisayar başında zamanın nereye gittiğini kaydeden masaüstü uygulaması.',
    en: 'A desktop app that records where your time goes at the computer.',
  },
  {
    name: 'Claude Code Prompts',
    repo: 'Rtur2003/Claude-Code-Promts-Skills',
    url: 'https://github.com/Rtur2003/Claude-Code-Promts-Skills',
    stack: 'Prompt library',
    tr: 'Kodlama ajanları için yazdığım prompt ve skill kütüphanesi.',
    en: 'My prompt and skill library for coding agents.',
  },
];

// Where a project can be opened, or null while its repository is closed to the public.
export function projectUrl(track, repos, lang = 'tr') {
  const onlyOnGitHub = track.url === `https://github.com/${track.repo}`;
  if (onlyOnGitHub && repos[track.repo]?.closed) return null;
  return lang === 'en' ? track.urlEn ?? track.url : track.url;
}
