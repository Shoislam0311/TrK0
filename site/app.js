(() => {
  "use strict";

  const REPO = "Shoislam0311/TrK0";
  const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=100`;
  const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
  const LATEST_PAGE = `https://github.com/${REPO}/releases/latest`;
  const THEME_KEY = "trk0-theme";

  const ABI_INFO = {
    arm64: { slug: "arm64-v8a", label: "ARM64", fileLabel: "arm64" },
    armv7: { slug: "armeabi-v7a", label: "ARMv7", fileLabel: "armv7" },
    x86_64: { slug: "x86_64", label: "x86_64", fileLabel: "x86_64" },
  };

  // Baked fallback so downloads work when live release data is unavailable (for example API rate limits).
  // Kept current with the latest tagged release; sizes are approximate until
  // the live GitHub API replaces them.
  const FALLBACK_RELEASE = {
    tag_name: "v1.3.5",
    name: "TrK0 v1.3.5",
    html_url: "https://github.com/Shoislam0311/TrK0/releases/tag/v1.3.5",
    published_at: "2026-12-28T00:00:00Z",
    prerelease: false,
    draft: false,
    body: "Signed-in YouTube Music playback, radio, profile photo import, sound toggles, audio source switcher, full artist catalogs and lyrics fixes.",
    assets: [
      {
        name: "trk0-v1.3.5-arm64-v8a.apk",
        size: 55813836,
        browser_download_url: "https://github.com/Shoislam0311/TrK0/releases/download/v1.3.5/trk0-v1.3.5-arm64-v8a.apk",
      },
      {
        name: "trk0-v1.3.5-armeabi-v7a.apk",
        size: 43066126,
        browser_download_url: "https://github.com/Shoislam0311/TrK0/releases/download/v1.3.5/trk0-v1.3.5-armeabi-v7a.apk",
      },
      {
        name: "trk0-v1.3.5-x86_64.apk",
        size: 58208559,
        browser_download_url: "https://github.com/Shoislam0311/TrK0/releases/download/v1.3.5/trk0-v1.3.5-x86_64.apk",
      },
    ],
  };

  /* Theme ---------------------------------------------------------------- */

  const themeMeta = document.querySelector('meta[name="color-scheme"]');
  const themeColor = document.getElementById("theme-color");
  const themeToggle = document.getElementById("theme-toggle");
  const themeLabel = document.getElementById("theme-label");
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

  const readSavedTheme = () => {
    try {
      const value = localStorage.getItem(THEME_KEY);
      return value === "light" || value === "dark" ? value : null;
    } catch {
      return null;
    }
  };

  const effectiveTheme = () => readSavedTheme() || (systemDark.matches ? "dark" : "light");

  const applyTheme = (theme, persist) => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    if (themeMeta) themeMeta.content = theme;
    if (themeColor) themeColor.content = theme === "dark" ? "#080808" : "#f2f2f0";
    if (themeLabel) themeLabel.textContent = theme === "dark" ? "Ink" : "Paper";
    if (themeToggle) {
      const next = theme === "dark" ? "Paper" : "Ink";
      themeToggle.setAttribute("aria-label", `Theme: ${theme === "dark" ? "Ink" : "Paper"}. Switch to ${next}`);
      themeToggle.title = `Switch to ${next} theme`;
    }
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch {
        /* Private mode: theme still applies for this page view. */
      }
    }
  };

  const initTheme = () => {
    applyTheme(effectiveTheme(), false);
    if (themeToggle) {
      themeToggle.addEventListener("click", () => {
        applyTheme(effectiveTheme() === "dark" ? "light" : "dark", true);
      });
    }
    const onSystemChange = () => {
      if (!readSavedTheme()) applyTheme(effectiveTheme(), false);
    };
    if (typeof systemDark.addEventListener === "function") {
      systemDark.addEventListener("change", onSystemChange);
    } else if (typeof systemDark.addListener === "function") {
      systemDark.addListener(onSystemChange);
    }
  };

  /* Showcase tabs -------------------------------------------------------- */

  const initShowcase = () => {
    const tabs = [...document.querySelectorAll(".showcase-tab")];
    if (!tabs.length) return;
    const panels = [...document.querySelectorAll(".player-panel")];
    const fact = document.getElementById("showcase-fact");

    const select = (tab, focus) => {
      tabs.forEach((item) => {
        const active = item === tab;
        item.setAttribute("aria-selected", String(active));
        item.tabIndex = active ? 0 : -1;
      });
      panels.forEach((panel) => {
        panel.hidden = panel.dataset.panel !== tab.dataset.showcase;
      });
      if (fact) fact.textContent = tab.dataset.fact || "";
      if (focus) tab.focus();
    };

    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => select(tab, false));
      tab.addEventListener("keydown", (event) => {
        let next = null;
        if (event.key === "ArrowDown" || event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
        else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
        else if (event.key === "Home") next = tabs[0];
        else if (event.key === "End") next = tabs[tabs.length - 1];
        if (!next) return;
        event.preventDefault();
        select(next, true);
      });
    });
  };

  /* Copy button ---------------------------------------------------------- */

  const initCopy = () => {
    document.querySelectorAll("[data-copy]").forEach((button) => {
      const status = button.parentElement ? button.parentElement.querySelector(".copy-status") : null;
      let timer = 0;
      button.addEventListener("click", async () => {
        const target = document.getElementById(button.dataset.copy);
        if (!target) return;
        const text = target.textContent.trim();
        let copied = false;

        try {
          if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            copied = true;
          }
        } catch {
          copied = false;
        }

        if (!copied) {
          const scratch = document.createElement("textarea");
          scratch.value = text;
          scratch.setAttribute("readonly", "");
          scratch.style.position = "fixed";
          scratch.style.opacity = "0";
          document.body.appendChild(scratch);
          scratch.select();
          try {
            copied = document.execCommand("copy");
          } catch {
            copied = false;
          }
          scratch.remove();
        }

        if (!copied) {
          try {
            const range = document.createRange();
            range.selectNodeContents(target);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
          } catch {
            /* Selecting is best-effort on old browsers. */
          }
        }

        button.textContent = copied ? "Copied" : "Copy failed";
        button.toggleAttribute("data-copied", copied);
        button.toggleAttribute("data-failed", !copied);
        if (status) status.textContent = copied ? "Address copied" : "Select the address to copy";

        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          button.textContent = "Copy address";
          button.removeAttribute("data-copied");
          button.removeAttribute("data-failed");
          if (status) status.textContent = "";
        }, 2200);
      });
    });
  };

  /* Release data --------------------------------------------------------- */

  const formatTag = (tag) => (tag.startsWith("v") ? tag : `v${tag}`);
  const safeHref = (url, fallback) => {
    try {
      const parsed = new URL(url, window.location.href);
      return parsed.protocol === "https:" && parsed.hostname === "github.com" ? parsed.href : fallback;
    } catch {
      return fallback;
    }
  };
  const formatDate = (iso) => {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
  };
  const formatBytes = (bytes) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    return `${(bytes / 1048576).toFixed(1)} MB`;
  };
  const excerpt = (body) => {
    if (!body) return "";
    const lines = [];
    for (const raw of String(body).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) {
        if (lines.length) break;
        continue;
      }
      if (/^#{1,6}\s/.test(line)) {
        if (lines.length) break;
        continue;
      }
      if (/^```/.test(line)) continue;
      lines.push(line);
    }
    const text = lines
      .join(" ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`~]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length <= 170) return text;
    const cut = text.slice(0, 170);
    const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    return stop > 80 ? cut.slice(0, stop + 1) : `${cut.slice(0, 167).trimEnd()}…`;
  };

  const assetsByAbi = (release) => {
    const map = new Map();
    if (!release || !Array.isArray(release.assets)) return map;
    for (const asset of release.assets) {
      const name = String(asset.name || "").toLowerCase();
      if (!name.endsWith(".apk")) continue;
      for (const [abi, info] of Object.entries(ABI_INFO)) {
        if (name.endsWith(`-${info.slug}.apk`)) {
          map.set(abi, asset);
          break;
        }
      }
    }
    return map;
  };

  const abiLabelForAsset = (name) => {
    const lower = String(name || "").toLowerCase();
    for (const info of Object.values(ABI_INFO)) {
      if (lower.endsWith(`-${info.slug}.apk`)) return info.label;
    }
    return "APK";
  };

  const detectAbi = () => {
    const ua = navigator.userAgent || "";
    if (!/Android/i.test(ua)) return null;
    if (/\b(x86_64|x86|i686)\b/i.test(ua)) return "x86_64";
    if (/\b(armv7|armeabi|arm)\b/i.test(ua) && !/arm64|aarch64/i.test(ua)) return "armv7";
    return "arm64";
  };

  const initReleases = () => {
    const statusEl = document.getElementById("release-status");
    const consoleDownload = document.getElementById("console-download");
    const consoleLabel = document.getElementById("console-download-label");
    const consoleFile = document.getElementById("console-file");
    const consoleNotes = document.getElementById("console-notes");
    const releaseList = document.getElementById("release-list");
    const downloadStatus = document.getElementById("download-status");
    const downloadCards = [...document.querySelectorAll("[data-download-abi]")];
    const radios = [...document.querySelectorAll('input[name="abi"]')];

    const state = {
      selectedAbi: "arm64",
      latest: null,
      downloadRelease: null,
      assets: new Map(),
      releases: [],
    };

    const detected = detectAbi();
    if (detected) {
      state.selectedAbi = detected;
      const radio = radios.find((item) => item.value === detected);
      if (radio) radio.checked = true;
    }

    const updateConsoleDownload = () => {
      const asset = state.assets.get(state.selectedAbi);
      const label = ABI_INFO[state.selectedAbi].label;
      if (asset) {
        const href = safeHref(asset.browser_download_url, RELEASES_PAGE);
        if (consoleDownload) consoleDownload.href = href;
        if (consoleLabel) consoleLabel.textContent = `Download ${label} APK`;
        if (consoleFile) consoleFile.textContent = `${asset.name} · ${formatBytes(asset.size)}`.trim();
        return;
      }
      const target = state.latest || state.downloadRelease;
      if (consoleDownload) consoleDownload.href = target ? safeHref(target.html_url, RELEASES_PAGE) : LATEST_PAGE;
      if (consoleLabel) consoleLabel.textContent = target ? `Open ${formatTag(target.tag_name)} release` : "Open latest release";
      if (consoleFile) consoleFile.textContent = target ? "No APK asset for this build in the selected release." : "APK links load from GitHub Releases.";
    };

    const updateDownloadCards = () => {
      downloadCards.forEach((card) => {
        const abi = card.dataset.downloadAbi;
        const asset = state.assets.get(abi);
        const nameEl = card.querySelector("[data-asset-name]");
        const actionEl = card.querySelector(".download-action");
        if (asset) {
          card.href = safeHref(asset.browser_download_url, RELEASES_PAGE);
          if (nameEl) nameEl.textContent = `${asset.name}${asset.size ? ` · ${formatBytes(asset.size)}` : ""}`;
          if (actionEl) actionEl.textContent = "Download APK ↓";
        } else {
          const target = state.latest || state.downloadRelease;
          card.href = target ? safeHref(target.html_url, RELEASES_PAGE) : LATEST_PAGE;
          if (nameEl) nameEl.textContent = "No APK asset in this release";
          if (actionEl) actionEl.textContent = "View release ↗";
        }
      });
    };

    const updateVersionText = () => {
      if (!state.latest) return;
      const tag = formatTag(state.latest.tag_name);
      document.querySelectorAll("[data-release-version]").forEach((el) => {
        el.textContent = tag;
      });
    };

    const renderReleaseUI = () => {
      const latest = state.latest;
      const downloadRelease = state.downloadRelease;
      const latestHasAssets = assetsByAbi(latest).size > 0;
      const latestTag = formatTag(latest.tag_name);
      const date = formatDate(latest.published_at);

      updateVersionText();
      updateConsoleDownload();
      updateDownloadCards();

      if (consoleNotes) consoleNotes.href = safeHref(latest.html_url, RELEASES_PAGE);

      if (statusEl) {
        if (latestHasAssets) {
          statusEl.textContent = date ? `Latest build · Published ${date}` : "Latest build";
        } else if (downloadRelease && downloadRelease !== latest) {
          statusEl.textContent = `${latestTag} has no APK assets yet — latest downloadable build is ${formatTag(downloadRelease.tag_name)}.`;
        } else {
          statusEl.textContent = `${latestTag} has no APK assets published yet.`;
        }
      }

      if (downloadStatus) {
        if (!latestHasAssets) {
          downloadStatus.hidden = false;
          downloadStatus.textContent =
            downloadRelease && downloadRelease !== latest
              ? `${latestTag} is published, but its APK assets are not available yet. The download buttons above serve ${formatTag(downloadRelease.tag_name)}, the newest release with APK files.`
              : `${latestTag} is published, but its APK assets are not available yet. Check the release page for updates.`;
        } else {
          downloadStatus.hidden = true;
          downloadStatus.textContent = "";
        }
      }
    };

    const renderArchive = () => {
      if (!releaseList) return;
      releaseList.textContent = "";
      const releases = state.releases;
      const latest = state.latest;
      const latestAssets = assetsByAbi(latest);

      const latestCard = document.createElement("article");
      latestCard.className = "release-latest";

      const top = document.createElement("div");
      top.className = "release-latest-top";

      const headingWrap = document.createElement("div");
      const title = document.createElement("h3");
      title.className = "release-title";
      title.textContent = latest.name || `TrK0 ${formatTag(latest.tag_name)}`;
      headingWrap.append(title);

      const meta = document.createElement("div");
      meta.className = "release-meta";
      const dateText = formatDate(latest.published_at);
      if (dateText) {
        const dateSpan = document.createElement("span");
        dateSpan.textContent = dateText;
        meta.appendChild(dateSpan);
      }
      if (latest.html_url) {
        const ghLink = document.createElement("a");
        ghLink.className = "text-link";
        ghLink.href = safeHref(latest.html_url, RELEASES_PAGE);
        ghLink.textContent = "Open on GitHub →";
        meta.appendChild(ghLink);
      }
      top.append(headingWrap, meta);
      latestCard.appendChild(top);

      const descText = excerpt(latest.body);
      if (descText) {
        const desc = document.createElement("p");
        desc.className = "release-desc";
        desc.textContent = descText;
        latestCard.appendChild(desc);
      }

      if (latestAssets.size) {
        const assetsWrap = document.createElement("div");
        assetsWrap.className = "release-assets";
        [...latestAssets.values()].forEach((asset) => {
          const link = document.createElement("a");
          link.className = "asset-row";
          link.href = safeHref(asset.browser_download_url, RELEASES_PAGE);

          const arch = document.createElement("span");
          arch.className = "asset-arch";
          arch.textContent = abiLabelForAsset(asset.name);

          const name = document.createElement("span");
          name.className = "asset-name";
          name.textContent = asset.name;

          const size = document.createElement("span");
          size.className = "asset-meta";
          size.textContent = formatBytes(asset.size);

          const arrow = document.createElement("span");
          arrow.className = "asset-arrow";
          arrow.setAttribute("aria-hidden", "true");
          arrow.textContent = "↓";

          link.append(arch, name, size, arrow);
          assetsWrap.appendChild(link);
        });
        latestCard.appendChild(assetsWrap);
      } else {
        const empty = document.createElement("p");
        empty.className = "release-empty";
        empty.textContent = "APK assets have not been published for this release yet.";
        if (state.downloadRelease && state.downloadRelease !== latest) {
          empty.textContent += ` The download section currently serves ${formatTag(state.downloadRelease.tag_name)}, the newest release with APK files.`;
        }
        latestCard.appendChild(empty);
      }

      const links = document.createElement("div");
      links.className = "release-links";
      if (latest.html_url) {
        const notes = document.createElement("a");
        notes.className = "text-link";
        notes.href = safeHref(latest.html_url, RELEASES_PAGE);
        notes.textContent = "Release page →";
        links.appendChild(notes);
      }
      const all = document.createElement("a");
      all.className = "text-link";
      all.href = RELEASES_PAGE;
      all.textContent = "All releases on GitHub →";
      links.appendChild(all);
      latestCard.appendChild(links);

      releaseList.appendChild(latestCard);

      const olderReleases = releases.filter((release) => release !== latest);
      if (olderReleases.length) {
        const archive = document.createElement("div");
        archive.className = "release-archive";

        const older = document.createElement("div");
        older.className = "archive-older";
        older.hidden = true;

        olderReleases.forEach((release) => {
          const row = document.createElement("a");
          row.className = "release-row";
          row.href = safeHref(release.html_url, RELEASES_PAGE);

          const left = document.createElement("div");
          const h3 = document.createElement("h3");
          h3.textContent = release.name || `TrK0 ${formatTag(release.tag_name)}`;
          const p = document.createElement("p");
          p.textContent = excerpt(release.body) || "Release notes on GitHub.";
          left.append(h3, p);

          const right = document.createElement("div");
          right.className = "release-row-meta";
          const assets = assetsByAbi(release);
          const count = assets.size;
          const countSpan = document.createElement("span");
          countSpan.textContent = count ? `${count} APK${count === 1 ? "" : "s"}` : "No APK assets";
          const dateSpan = document.createElement("span");
          dateSpan.textContent = formatDate(release.published_at);
          right.append(countSpan);

          row.append(left, right);
          older.appendChild(row);
        });

        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "btn btn-secondary archive-toggle";
        toggle.textContent = `Show older releases (${olderReleases.length})`;
        toggle.setAttribute("aria-expanded", "false");
        toggle.addEventListener("click", () => {
          const open = older.hidden;
          older.hidden = !open;
          toggle.setAttribute("aria-expanded", String(open));
          toggle.textContent = open ? "Hide older releases" : `Show older releases (${olderReleases.length})`;
        });

        archive.append(older, toggle);
        releaseList.appendChild(archive);
      }
    };

    radios.forEach((radio) => {
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        state.selectedAbi = radio.value;
        updateConsoleDownload();
      });
    });

    const applyReleases = (data) => {
      if (!Array.isArray(data)) throw new Error("Unexpected release response");
      const releases = data.filter((item) => item && !item.draft && typeof item.tag_name === "string");
      if (!releases.length) throw new Error("No published releases");

      state.releases = releases;
      state.latest = releases.find((item) => !item.prerelease) || releases[0];

      const latestMap = assetsByAbi(state.latest);
      if (latestMap.size) {
        state.downloadRelease = state.latest;
        state.assets = latestMap;
      } else {
        const withAssets = releases.find((item) => assetsByAbi(item).size);
        state.downloadRelease = withAssets || state.latest;
        state.assets = withAssets ? assetsByAbi(withAssets) : new Map();
      }

      renderReleaseUI();
      renderArchive();
    };

    applyReleases([FALLBACK_RELEASE]);

    const parseReleaseResponse = (response) => {
      if (!response.ok) throw new Error(`Release data responded ${response.status}`);
      return response.json();
    };

    fetch("./releases.json")
      .then(parseReleaseResponse)
      .catch(() =>
        fetch(RELEASES_API, {
          headers: { Accept: "application/vnd.github+json" },
        }).then(parseReleaseResponse)
      )
      .then(applyReleases)
      .catch(() => {
        if (statusEl) {
          statusEl.textContent = `Bundled release ${formatTag(state.latest.tag_name)} · Published ${formatDate(state.latest.published_at)}`;
        }
      });
  };

  initTheme();
  initShowcase();
  initCopy();
  initReleases();
})();
