// Hero banner image paths per theme (Dark / Light Mode)
// Leave empty "" to display the temporary skeleton placeholder
const HERO_BANNER_IMAGES = {
  dark: "assets/hero-banner-dark.webp",
  light: "assets/hero-banner-light.webp"
};

// Lightweight SVG gradient placeholder helper for game cards
function createPlaceholderBanner(label, colorStart, colorEnd) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${colorStart}"/>
        <stop offset="100%" stop-color="${colorEnd}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#g)"/>
    <circle cx="520" cy="80" r="90" fill="#ffffff" fill-opacity="0.08"/>
    <circle cx="110" cy="290" r="110" fill="#ffffff" fill-opacity="0.06"/>
    <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" fill-opacity="0.9" font-family="Segoe UI, Arial, sans-serif" font-size="28" font-weight="700" letter-spacing="2">${label}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

// Featured apps catalog displayed on the Gaming Hub
const APPS = [
  {
    id: "bot-racing",
    title: "BOT RACING ARENA",
    description: "🏁 Pick your number, hit START, and watch the race — decide the winner! ⚡🏆",
    ctaLabel: "PLAY NOW",
    banner: "assets/bot-racing-banner.webp",
    url: "games/bot-racing/index.html"
  },
  {
    id: "phantom-slot-machine",
    title: "PHANTOM SLOT MACHINE",
    description: "Pull the lever. Hold your breath. Hit your number. Feeling lucky? Step up and play!",
    ctaLabel: "PLAY NOW",
    banner: "assets/phantom-slots/hero-baner.webp",
    url: "games/phantom-slot-machine/index.html"
  },
  {
    id: "horse-racing",
    title: "HORSE RACING DERBY",
    description: "🍀 Pick your lucky number and unleash your robo-steed in a wild sprint packed with ⚡ turbo boosts, ☄️ surprise meteors, and 🏁 nail-biting photo finishes. Ready to steal the crown? 👑",
    ctaLabel: "PLAY NOW",
    banner: "assets/horse-racing-banner.webp",
    url: "games/horse-racing/index.html"
  },
  {
    id: "bubble-pop",
    title: "OUTNUMBER: BUBBLE POP",
    description: "🫧 Pick your lucky bubble and hold your breath through every 💦 splashy pop and ✨ surprise twist—will yours outlast the crowd to claim the crown? 👑",
    ctaLabel: "PLAY NOW",
    banner: "assets/bubble-pop-banner.webp",
    url: "games/bubble-pop/index.html"
  },
  {
    id: "pass-the-bomb",
    title: "PASS THE BOMB",
    description: "🔥 The fuse is burning down fast — whoever holds the bomb last goes boom! ⚡ Stay sharp through random chaos and outlast your friends! 🏆",
    ctaLabel: "PLAY NOW",
    banner: "assets/pass-the-bomb-banner.webp",
    url: "https://pass-the-bomb.phantom-arcade.workers.dev"
  },
  {
    id: "duck-race-arena",
    title: "DUCK RACE ARENA",
    description: "🦆 Chaotic 80-duck race simulator with custom randomizer presets. Jump in and race instantly!",
    ctaLabel: "PLAY NOW",
    banner: createPlaceholderBanner("DUCK RACE ARENA", "#0284C7", "#6366F1"),
    url: "#duck-race-arena"
  },
  {
    id: "neon-speedway",
    title: "NEON SPEEDWAY",
    description: "🏎️ High-speed retro arcade racer. Tune speeds, rival bots, and live leaderboards.",
    ctaLabel: "PLAY NOW",
    banner: createPlaceholderBanner("NEON SPEEDWAY", "#00B4D8", "#9333EA"),
    url: "#neon-speedway"
  },
  {
    id: "space-chaser",
    title: "SPACE CHASER",
    description: "🚀 Fast-paced cosmic survival loop. Upgrade your starship and unlock turbo power-ups.",
    ctaLabel: "PLAY NOW",
    banner: createPlaceholderBanner("SPACE CHASER", "#1E293B", "#7C3AED"),
    url: "#space-chaser"
  },
  {
    id: "chibi-dash",
    title: "CHIBI DASH",
    description: "🏃 Multiplayer obstacle dash simulator. Swap character sprites effortlessly on the fly.",
    ctaLabel: "PLAY NOW",
    banner: createPlaceholderBanner("CHIBI DASH", "#0EA5E9", "#10B981"),
    url: "#chibi-dash"
  },
  {
    id: "cyber-spin",
    title: "CYBER SPIN",
    description: "🎡 Interactive neon lucky wheel with lively random drops. Built for community events.",
    ctaLabel: "PLAY NOW",
    banner: createPlaceholderBanner("CYBER SPIN", "#4F46E5", "#EC4899"),
    url: "#cyber-spin"
  },
  {
    id: "pixel-brawl",
    title: "PIXEL BRAWL",
    description: "⚔️ Automated 2D pixel battle simulator. Tune fighter stats and watch rapid-fire showdowns.",
    ctaLabel: "PLAY NOW",
    banner: createPlaceholderBanner("PIXEL BRAWL", "#D97706", "#7C2D12"),
    url: "#pixel-brawl"
  }
];
