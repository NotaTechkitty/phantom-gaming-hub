document.addEventListener("DOMContentLoaded", () => {
  initThemeToggle();
  initHeroBanner();
  renderAppsGrid();
});

function initThemeToggle() {
  const toggleBtn = document.getElementById("theme-toggle");
  if (!toggleBtn) return;

  toggleBtn.addEventListener("click", () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    if (isLight) {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem("theme", "dark");
    } else {
      document.documentElement.setAttribute("data-theme", "light");
      localStorage.setItem("theme", "light");
    }
  });
}

function initHeroBanner() {
  const heroImg = document.getElementById("hero-banner-img");
  if (!heroImg) return;

  if (typeof HERO_BANNER_IMAGE === "string" && HERO_BANNER_IMAGE.trim() !== "") {
    heroImg.src = HERO_BANNER_IMAGE.trim();
    heroImg.addEventListener("load", () => {
      heroImg.classList.add("is-loaded");
    });
    heroImg.addEventListener("error", () => {
      heroImg.classList.remove("is-loaded");
    });
  }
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
    img.loading = "lazy";
    media.appendChild(img);

    const body = document.createElement("div");
    body.className = "app-card-body";

    const title = document.createElement("h3");
    title.className = "app-card-title";
    title.textContent = app.title;

    const desc = document.createElement("p");
    desc.className = "app-card-desc";
    desc.textContent = app.description;

    body.appendChild(title);
    body.appendChild(desc);

    card.appendChild(media);
    card.appendChild(body);
    fragment.appendChild(card);
  });

  grid.innerHTML = "";
  grid.appendChild(fragment);
}
