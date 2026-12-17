document.addEventListener("DOMContentLoaded", () => {
  initThemeToggle();
  initHeroBanner();
  renderAppsGrid();
});

function getCurrentTheme() {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

function initThemeToggle() {
  const toggleBtn = document.getElementById("theme-toggle");
  if (!toggleBtn) return;

  let alternatePreloaded = false;
  const preloadAlternateBanner = () => {
    if (alternatePreloaded) return;
    alternatePreloaded = true;
    const altTheme = getCurrentTheme() === "light" ? "dark" : "light";
    const altSrc = getHeroBannerSrc(altTheme);
    if (altSrc) {
      const preload = new Image();
      preload.src = altSrc;
    }
  };
  toggleBtn.addEventListener("pointerenter", preloadAlternateBanner, { once: true });
  toggleBtn.addEventListener("focus", preloadAlternateBanner, { once: true });

  toggleBtn.addEventListener("click", () => {
    const isLight = getCurrentTheme() === "light";
    if (isLight) {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem("theme", "dark");
    } else {
      document.documentElement.setAttribute("data-theme", "light");
      localStorage.setItem("theme", "light");
    }
    updateHeroBanner();
  });
}

function getHeroBannerSrc(theme) {
  if (typeof HERO_BANNER_IMAGES === "object" && HERO_BANNER_IMAGES !== null) {
    return (HERO_BANNER_IMAGES[theme] || HERO_BANNER_IMAGES.dark || "").trim();
  }
  if (typeof HERO_BANNER_IMAGE === "string") {
    return HERO_BANNER_IMAGE.trim();
  }
  return "";
}

function updateHeroBanner() {
  const heroImg = document.getElementById("hero-banner-img");
  if (!heroImg) return;

  const src = getHeroBannerSrc(getCurrentTheme());
  if (!src) {
    heroImg.classList.remove("is-loaded");
    heroImg.removeAttribute("src");
    return;
  }

  if (heroImg.getAttribute("src") !== src) {
    heroImg.src = src;
  } else if (heroImg.complete && heroImg.naturalWidth > 0) {
    heroImg.classList.add("is-loaded");
  }
}

function initHeroBanner() {
  const heroImg = document.getElementById("hero-banner-img");
  if (!heroImg) return;

  heroImg.addEventListener("load", () => {
    heroImg.classList.add("is-loaded");
  });
  heroImg.addEventListener("error", () => {
    heroImg.classList.remove("is-loaded");
  });

  if (heroImg.complete && heroImg.naturalWidth > 0) {
    heroImg.classList.add("is-loaded");
  }

  updateHeroBanner();
}

function renderAppsGrid() {
  const grid = document.getElementById("apps-grid");
  if (!grid || typeof APPS === "undefined" || !Array.isArray(APPS)) return;

  const fragment = document.createDocumentFragment();

  APPS.forEach((app) => {
    const card = document.createElement("a");
    card.className = "app-card";
    card.href = app.url || "#";
    card.setAttribute("aria-label", app.title);

    const media = document.createElement("div");
    media.className = "app-card-media";

    const img = document.createElement("img");
    img.className = "app-card-img";
    img.src = app.banner;
    img.alt = app.title;
    img.width = 640;
    img.height = 360;
    img.loading = "lazy";
    img.decoding = "async";
    media.appendChild(img);

    const body = document.createElement("div");
    body.className = "app-card-body";

    const title = document.createElement("h3");
    title.className = "app-card-title";
    title.textContent = app.title;

    const desc = document.createElement("p");
    desc.className = "app-card-desc";
    desc.textContent = app.description;

    const footer = document.createElement("div");
    footer.className = "app-card-footer";

    const cta = document.createElement("span");
    cta.className = "app-card-cta";

    const ctaIcon = document.createElement("span");
    ctaIcon.className = "cta-icon";
    ctaIcon.setAttribute("aria-hidden", "true");
    ctaIcon.textContent = "▶";

    const ctaLabel = document.createElement("span");
    ctaLabel.className = "cta-label";
    ctaLabel.textContent = app.ctaLabel || "PLAY NOW";

    const ctaArrow = document.createElement("span");
    ctaArrow.className = "cta-arrow";
    ctaArrow.setAttribute("aria-hidden", "true");
    ctaArrow.textContent = "→";

    cta.appendChild(ctaIcon);
    cta.appendChild(ctaLabel);
    cta.appendChild(ctaArrow);
    footer.appendChild(cta);

    body.appendChild(title);
    if (app.description) {
      body.appendChild(desc);
    }
    body.appendChild(footer);

    card.appendChild(media);
    card.appendChild(body);
    fragment.appendChild(card);
  });

  grid.innerHTML = "";
  grid.appendChild(fragment);
}
