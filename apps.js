// Cấu hình ảnh Hero Banner theo từng giao diện (Dark / Light Mode)
// Để trống "" nếu muốn hiển thị skeleton tạm thời
const HERO_BANNER_IMAGES = {
  dark: "assets/hero-banner-dark.webp",
  light: "assets/hero-banner-light.webp"
};

// Helper tạo placeholder SVG gradient gọn nhẹ cho từng thẻ game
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

// Danh sách ứng dụng hiển thị trên Gaming Hub
const APPS = [
  {
    id: "bot-racing",
    title: "BOT RACING ARENA",
    description: "Đua 2–200 bot ngẫu nhiên thời gian thực với Boost ⚡, Vấp ngã 💫 và kịch tính lật kèo sát vạch đích.",
    banner: "assets/bot-racing-banner.webp",
    url: "games/bot-racing/index.html"
  },
  {
    id: "duck-race-arena",
    title: "DUCK RACE ARENA",
    description: "Mô phỏng cuộc đua 80 chú vịt hỗn loạn với cấu hình ngẫu nhiên tùy chỉnh. Chơi ngay lập tức.",
    banner: createPlaceholderBanner("DUCK RACE ARENA", "#0284C7", "#6366F1"),
    url: "#duck-race-arena"
  },
  {
    id: "neon-speedway",
    title: "NEON SPEEDWAY",
    description: "Đua xe arcade retro tốc độ cao. Tùy chỉnh tốc độ, bot và bảng xếp hạng trực tiếp.",
    banner: createPlaceholderBanner("NEON SPEEDWAY", "#00B4D8", "#9333EA"),
    url: "#neon-speedway"
  },
  {
    id: "space-chaser",
    title: "SPACE CHASER",
    description: "Vòng lặp sinh tồn không gian nhịp độ nhanh. Nâng cấp tàu và các mô-đun tăng sức mạnh.",
    banner: createPlaceholderBanner("SPACE CHASER", "#1E293B", "#7C3AED"),
    url: "#space-chaser"
  },
  {
    id: "chibi-dash",
    title: "CHIBI DASH",
    description: "Trình mô phỏng chạy vượt chướng ngại vật nhiều người chơi. Đổi sprite nhân vật dễ dàng.",
    banner: createPlaceholderBanner("CHIBI DASH", "#0EA5E9", "#10B981"),
    url: "#chibi-dash"
  },
  {
    id: "cyber-spin",
    title: "CYBER SPIN",
    description: "Vòng quay may mắn tương tác với kết quả ngẫu nhiên sống động. Phù hợp cho sự kiện cộng đồng.",
    banner: createPlaceholderBanner("CYBER SPIN", "#4F46E5", "#EC4899"),
    url: "#cyber-spin"
  },
  {
    id: "pixel-brawl",
    title: "PIXEL BRAWL",
    description: "Vòng lặp mô phỏng chiến đấu 2D tự động. Tùy chỉnh chỉ số đấu sĩ và giao tranh nhanh.",
    banner: createPlaceholderBanner("PIXEL BRAWL", "#D97706", "#7C2D12"),
    url: "#pixel-brawl"
  }
];
