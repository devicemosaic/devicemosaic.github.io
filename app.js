(() => {
  const REPO = "devicemosaic/devicemosaic.github.io";
  const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=100`;

  function formatMegabytes(bytes) {
    if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
      return "DMG";
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB DMG`;
  }

  function pickDmgAsset(assets) {
    if (!Array.isArray(assets)) return null;
    return assets.find((a) => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".dmg")) || null;
  }

  function normalizeFromGithubReleases(releases) {
    if (!Array.isArray(releases)) return null;
    const published = releases
      .filter((r) => r && !r.draft && pickDmgAsset(r.assets))
      .sort((a, b) => new Date(b.published_at || 0) - new Date(a.published_at || 0));

    if (published.length === 0) return null;

    const latestOverall = published[0];
    const latestStable = published.find((r) => !r.prerelease) || null;
    const chosen = latestStable || latestOverall;
    const chosenDmg = pickDmgAsset(chosen.assets);

    let newerBeta = null;
    if (
      latestStable &&
      latestOverall.prerelease &&
      latestOverall.tag_name !== latestStable.tag_name &&
      new Date(latestOverall.published_at || 0) > new Date(latestStable.published_at || 0)
    ) {
      const betaDmg = pickDmgAsset(latestOverall.assets);
      if (betaDmg) {
        newerBeta = {
          tag: latestOverall.tag_name,
          downloadUrl: betaDmg.browser_download_url,
          releaseUrl: latestOverall.html_url
        };
      }
    }

    return {
      primary: {
        tag: chosen.tag_name,
        channel: chosen.prerelease ? "beta" : "release",
        prerelease: Boolean(chosen.prerelease),
        assetName: chosenDmg.name,
        downloadUrl: chosenDmg.browser_download_url,
        releaseUrl: chosen.html_url,
        sizeBytes: chosenDmg.size
      },
      newerBeta
    };
  }

  function applyReleaseState(state) {
    if (!state || !state.primary) return;
    const { primary, newerBeta } = state;
    const isBeta = primary.channel === "beta" || primary.prerelease === true;
    const channelKey = isBeta ? "beta" : "release";
    const channelLabel = isBeta ? "Beta" : "Release";

    document.querySelectorAll(".js-download-link").forEach((link) => {
      if (primary.downloadUrl) {
        link.href = primary.downloadUrl;
      }
    });

    document.querySelectorAll(".js-channel-pill").forEach((pill) => {
      pill.dataset.channel = channelKey;
      pill.textContent = channelLabel;
    });

    document.querySelectorAll(".js-version-tag").forEach((el) => {
      if (primary.tag) {
        el.textContent = primary.tag;
      }
    });

    document.querySelectorAll(".js-release-link").forEach((link) => {
      if (primary.releaseUrl) {
        link.href = primary.releaseUrl;
      }
    });

    document.querySelectorAll(".js-asset-size").forEach((el) => {
      el.textContent = formatMegabytes(primary.sizeBytes);
    });

    const betaNote = document.getElementById("newer-beta-note");
    const betaLink = document.getElementById("newer-beta-link");
    const betaTag = document.getElementById("newer-beta-tag");
    if (betaNote && betaLink && betaTag) {
      if (newerBeta && newerBeta.downloadUrl && newerBeta.tag) {
        betaLink.href = newerBeta.downloadUrl;
        betaTag.textContent = `${newerBeta.tag} Beta (DMG)`;
        betaNote.hidden = false;
      } else {
        betaNote.hidden = true;
      }
    }
  }

  async function hydrateRelease() {
    try {
      const localRes = await fetch("./release.json", { cache: "no-cache" });
      if (localRes.ok) {
        const baked = await localRes.json();
        applyReleaseState(baked);
      }
    } catch {
      // Inline HTML defaults remain active.
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    try {
      const ghRes = await fetch(RELEASES_API, {
        headers: { Accept: "application/vnd.github+json" },
        signal: controller.signal
      });
      if (ghRes.ok) {
        const releases = await ghRes.json();
        const live = normalizeFromGithubReleases(releases);
        if (live) {
          applyReleaseState(live);
        }
      }
    } catch {
      // Offline, private/uncreated repo, or rate-limited: baked values stay intact.
    } finally {
      window.clearTimeout(timer);
    }
  }

  function setupWorkspaceTabs() {
    const tabs = Array.from(document.querySelectorAll('[role="tab"][data-view]'));
    const panels = Array.from(document.querySelectorAll('[role="tabpanel"][data-panel]'));
    if (tabs.length === 0) return;

    function activate(targetTab, focusTab = false) {
      const view = targetTab.dataset.view;
      tabs.forEach((tab) => {
        const active = tab === targetTab;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.tabIndex = active ? 0 : -1;
      });
      panels.forEach((panel) => {
        const active = panel.dataset.panel === view;
        panel.classList.toggle("is-active", active);
        panel.hidden = !active;
      });
      if (focusTab) {
        targetTab.focus();
      }
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => activate(tab, false));
      tab.addEventListener("keydown", (event) => {
        let nextIndex = null;
        if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = tabs.length - 1;
        if (nextIndex !== null) {
          event.preventDefault();
          activate(tabs[nextIndex], true);
        }
      });
    });
  }

  function setupTheme() {
    const button = document.querySelector(".theme-toggle");
    if (!button) return;

    const names = { system: "System", light: "Light", dark: "Dark" };
    const order = Object.keys(names);
    // A source's media query only sees the computer, so a picked Theme overrides it.
    const darkShots = { system: "(prefers-color-scheme: dark)", light: "not all", dark: "all" };

    function apply(choice) {
      if (choice === "system") {
        delete document.documentElement.dataset.theme;
      } else {
        document.documentElement.dataset.theme = choice;
      }
      document.querySelectorAll(".js-dark-shot").forEach((source) => {
        source.media = darkShots[choice];
      });
      button.dataset.choice = choice;
      const next = order[(order.indexOf(choice) + 1) % order.length];
      button.title = `Theme: ${names[choice]}`;
      button.setAttribute("aria-label", `Theme: ${names[choice]}. Switch to ${names[next]}.`);
    }

    button.addEventListener("click", () => {
      const next = order[(order.indexOf(button.dataset.choice) + 1) % order.length];
      apply(next);
      try {
        localStorage.setItem("theme", next);
      } catch {
        // Storage is blocked: the choice lasts until the page is left.
      }
    });

    apply(document.documentElement.dataset.theme || "system");
    button.hidden = false;
  }

  setupTheme();
  setupWorkspaceTabs();
  hydrateRelease();
})();
