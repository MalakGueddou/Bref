(function () {
  const state = {
    links: Array.isArray(window.INITIAL_LINKS) ? window.INITIAL_LINKS : [],
    selectedCode: null,
  };

  const form = document.getElementById("shorten-form");
  const urlInput = document.getElementById("url-input");
  const aliasInput = document.getElementById("alias-input");
  const submitBtn = document.getElementById("submit-btn");
  const formError = document.getElementById("form-error");

  const passEmpty = document.getElementById("pass-empty");
  const passContent = document.getElementById("pass-content");
  const passClickCount = document.getElementById("pass-click-count");
  const passLastClick = document.getElementById("pass-last-click");
  const passQrImg = document.getElementById("pass-qr-img");
  const passShortCode = document.getElementById("pass-short-code");
  const passOriginalUrl = document.getElementById("pass-original-url");
  const passCopyBtn = document.getElementById("pass-copy-btn");
  const passOpenBtn = document.getElementById("pass-open-btn");
  const passDownloadBtn = document.getElementById("pass-download-btn");

  const historySection = document.getElementById("history-section");
  const historySubtitle = document.getElementById("history-subtitle");
  const historyEmpty = document.getElementById("history-empty");
  const historyTableWrap = document.getElementById("history-table-wrap");
  const historyTbody = document.getElementById("history-tbody");

  const totalLinksEl = document.getElementById("total-links-count");
  const totalClicksEl = document.getElementById("total-clicks-count");
  const statLinksEl = document.getElementById("stat-links");
  const statClicksEl = document.getElementById("stat-clicks");
  const statTopCodeEl = document.getElementById("stat-top-code");
  const statTopClicksEl = document.getElementById("stat-top-clicks");
  const tableEmpty = document.getElementById("table-empty");
  const tableWrap = document.querySelector(".table-wrap");
  const tbody = document.getElementById("links-tbody");
  const toastEl = document.getElementById("toast");

  let toastTimer = null;

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  function showError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }

  function clearError() {
    formError.hidden = true;
    formError.textContent = "";
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(label),
        () => showToast("Copie impossible sur ce navigateur")
      );
    } else {
      showToast("Copie non disponible");
    }
  }

  function updateSummaryCounts() {
    const totalLinks = state.links.length;
    const totalClicks = state.links.reduce((sum, item) => sum + Number(item.clicks || 0), 0);
    totalLinksEl.textContent = String(totalLinks);
    totalClicksEl.textContent = String(totalClicks);
    if (statLinksEl) statLinksEl.textContent = String(totalLinks);
    if (statClicksEl) statClicksEl.textContent = String(totalClicks);
    if (statTopCodeEl && statTopClicksEl) {
      if (state.links.length === 0) {
        statTopCodeEl.textContent = "—";
        statTopClicksEl.textContent = "";
      } else {
        const top = [...state.links].sort(
          (a, b) => Number(b.clicks || 0) - Number(a.clicks || 0)
        )[0];
        statTopCodeEl.textContent = "/r/" + top.code;
        statTopClicksEl.textContent =
          String(top.clicks) + (Number(top.clicks) > 1 ? " clics" : " clic");
      }
    }
  }

  function formatDateFr(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return new Intl.DateTimeFormat("fr-FR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    }).format(date);
  }

  function formatTimeFr(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  function renderHistoryEmpty() {
    historySection.hidden = true;
    historyTbody.textContent = "";
    historyTableWrap.hidden = true;
    historyEmpty.hidden = false;
    if (passLastClick) passLastClick.textContent = "Redirection comptabilisée";
  }

  async function loadHistory(code) {
    if (!code) {
      renderHistoryEmpty();
      return;
    }
    historySection.hidden = false;
    historySubtitle.textContent = "/r/" + code;

    try {
      const response = await fetch("/api/links/" + encodeURIComponent(code) + "/history");
      if (!response.ok) return;
      const data = await response.json();
      if (state.selectedCode !== code) return;

      const recent = Array.isArray(data.recent) ? data.recent : [];
      historyTbody.textContent = "";

      if (recent.length === 0) {
        historyEmpty.hidden = false;
        historyTableWrap.hidden = true;
        if (passLastClick) passLastClick.textContent = "Aucun clic pour le moment";
        return;
      }

      historyEmpty.hidden = true;
      historyTableWrap.hidden = false;
      if (passLastClick) {
        passLastClick.textContent = "";
        passLastClick.appendChild(document.createTextNode("Dernier clic"));
        passLastClick.appendChild(document.createElement("br"));
        const dateSpan = document.createElement("span");
        dateSpan.className = "pass-last-click-date";
        dateSpan.textContent = formatDateFr(recent[0].clickedAt);
        passLastClick.appendChild(dateSpan);
      }

      recent.forEach((item, index) => {
        const tr = document.createElement("tr");

        const tdNum = document.createElement("td");
        tdNum.className = "cell-visit-num";
        tdNum.textContent = "#" + String(index + 1);

        const tdDate = document.createElement("td");
        tdDate.className = "cell-visit-date";
        tdDate.textContent = formatDateFr(item.clickedAt);

        const tdTime = document.createElement("td");
        tdTime.className = "cell-visit-time";
        tdTime.textContent = formatTimeFr(item.clickedAt);

        tr.appendChild(tdNum);
        tr.appendChild(tdDate);
        tr.appendChild(tdTime);
        historyTbody.appendChild(tr);
      });
    } catch {
      // Ignorer les erreurs réseau temporaires
    }
  }

  function renderActivePass(link) {
    if (!link) {
      state.selectedCode = null;
      passEmpty.hidden = false;
      passContent.hidden = true;
      passQrImg.removeAttribute("src");
      passShortCode.textContent = "";
      passOriginalUrl.textContent = "";
      passClickCount.textContent = "0";
      renderHistoryEmpty();
      return;
    }

    const isSameCode = state.selectedCode === link.code;
    state.selectedCode = link.code;
    passEmpty.hidden = true;
    passContent.hidden = false;
    passClickCount.textContent = String(link.clicks);
    passShortCode.textContent = "/r/" + link.code;
    passOriginalUrl.textContent = link.originalUrl.replace(/^https?:\/\//, "");
    passOriginalUrl.title = link.originalUrl;
    if (!isSameCode || !passQrImg.getAttribute("src")) {
      passQrImg.src = "/qr/" + encodeURIComponent(link.code);
      passQrImg.alt = "QR code pour /r/" + link.code;
    }
    passOpenBtn.href = "/r/" + encodeURIComponent(link.code);
    passDownloadBtn.href = "/qr/" + encodeURIComponent(link.code) + "?download=1";
    loadHistory(link.code);
  }

  function createTrashIcon() {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const polyline = document.createElementNS(svgNS, "polyline");
    polyline.setAttribute("points", "3 6 5 6 21 6");
    svg.appendChild(polyline);

    const paths = [
      "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
      "M10 11v6",
      "M14 11v6",
      "M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2",
    ];
    for (const d of paths) {
      const path = document.createElementNS(svgNS, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    }
    return svg;
  }

  function selectLink(link) {
    renderActivePass(link);
    renderTable();
    const passCard = document.querySelector(".pass-card");
    if (passCard && passCard.getBoundingClientRect().top < 0) {
      passCard.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function deleteLink(code) {
    try {
      const response = await fetch("/api/links/" + encodeURIComponent(code), {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showToast(data.error || "Impossible de supprimer ce lien.");
        return;
      }

      state.links = state.links.filter((item) => item.code !== code);
      const nextActive =
        state.selectedCode === code
          ? state.links[0] || null
          : state.links.find((item) => item.code === state.selectedCode) || state.links[0] || null;
      updateSummaryCounts();
      renderActivePass(nextActive);
      renderTable();
      showToast("Lien /r/" + code + " supprimé");
    } catch {
      showToast("Erreur lors de la suppression du lien.");
    }
  }

  function renderTable() {
    if (state.links.length === 0) {
      tableEmpty.hidden = false;
      tableWrap.hidden = true;
      tbody.innerHTML = "";
      return;
    }

    tableEmpty.hidden = true;
    tableWrap.hidden = false;
    tbody.innerHTML = "";

    for (const link of state.links) {
      const tr = document.createElement("tr");
      tr.dataset.code = link.code;
      if (link.code === state.selectedCode) {
        tr.classList.add("is-active");
      }
      tr.addEventListener("click", () => selectLink(link));

      const tdCode = document.createElement("td");
      tdCode.className = "cell-code";
      const anchor = document.createElement("a");
      anchor.href = "/r/" + encodeURIComponent(link.code);
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.className = "short-link";
      anchor.textContent = "/r/" + link.code;
      anchor.addEventListener("click", (event) => {
        event.stopPropagation();
        renderActivePass(link);
        renderTable();
        window.setTimeout(refreshLinks, 600);
      });
      tdCode.appendChild(anchor);
      const mobileUrl = document.createElement("p");
      mobileUrl.className = "cell-url-mobile";
      mobileUrl.textContent = link.originalUrl.replace(/^https?:\/\//, "");
      tdCode.appendChild(mobileUrl);

      const tdUrl = document.createElement("td");
      tdUrl.className = "cell-url";
      tdUrl.title = link.originalUrl;
      tdUrl.textContent = link.originalUrl;

      const tdClicks = document.createElement("td");
      tdClicks.className = "cell-num";
      tdClicks.textContent = String(link.clicks);

      const tdActions = document.createElement("td");
      tdActions.className = "cell-actions";

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "link-action";
      copyBtn.textContent = "Copier";
      copyBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        copyText(link.shortUrl, "Lien /r/" + link.code + " copié");
      });

      const qrBtn = document.createElement("button");
      qrBtn.type = "button";
      qrBtn.className = "link-action link-action-emerald";
      qrBtn.textContent = "QR code";
      qrBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        selectLink(link);
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "link-action-delete";
      deleteBtn.setAttribute("aria-label", "Supprimer /r/" + link.code);
      deleteBtn.title = "Supprimer";
      deleteBtn.appendChild(createTrashIcon());
      deleteBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        deleteLink(link.code);
      });

      tdActions.appendChild(copyBtn);
      tdActions.appendChild(qrBtn);
      tdActions.appendChild(deleteBtn);

      tr.appendChild(tdCode);
      tr.appendChild(tdUrl);
      tr.appendChild(tdClicks);
      tr.appendChild(tdActions);
      tbody.appendChild(tr);
    }
  }

  let isRefreshing = false;

  function linksSignature(list) {
    return list.map((item) => item.code + ":" + item.clicks).join("|");
  }

  async function refreshLinks() {
    if (isRefreshing) return;
    isRefreshing = true;
    try {
      const response = await fetch("/api/links", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      const nextLinks = Array.isArray(data.links) ? data.links : [];
      if (linksSignature(nextLinks) === linksSignature(state.links)) {
        return;
      }

      state.links = nextLinks;
      updateSummaryCounts();
      renderTable();

      const active =
        state.links.find((item) => item.code === state.selectedCode) || state.links[0] || null;
      renderActivePass(active);
    } catch {
      // Ignorer les erreurs réseau temporaires lors du rafraîchissement
    } finally {
      isRefreshing = false;
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearError();

    const value = urlInput.value.trim();
    const aliasValue = aliasInput ? aliasInput.value.trim() : "";
    if (!value) {
      showError("Veuillez saisir une URL longue.");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Création…";

    try {
      const response = await fetch("/api/shorten", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value, alias: aliasValue }),
      });
      const data = await response.json();
      if (!response.ok) {
        showError(data.error || "Impossible de raccourcir cette URL.");
        return;
      }

      const created = data.link;
      state.links = [created, ...state.links];
      urlInput.value = "";
      if (aliasInput) aliasInput.value = "";
      updateSummaryCounts();
      renderTable();
      renderActivePass(created);
      showToast("Lien /r/" + created.code + " généré");
    } catch {
      showError("Erreur de connexion au serveur Flask.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Raccourcir";
    }
  });

  passCopyBtn.addEventListener("click", () => {
    const active = state.links.find((item) => item.code === state.selectedCode);
    if (active) {
      copyText(active.shortUrl, "Lien /r/" + active.code + " copié");
    }
  });

  passOpenBtn.addEventListener("click", () => {
    window.setTimeout(refreshLinks, 600);
  });

  if (state.links.length > 0) {
    renderActivePass(state.links[0]);
    renderTable();
  } else {
    renderActivePass(null);
  }

  // Actualisation automatique discrète toutes les 5 s quand l'onglet est visible
  window.setInterval(() => {
    if (!document.hidden) {
      refreshLinks();
    }
  }, 5000);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      refreshLinks();
    }
  });
})();
