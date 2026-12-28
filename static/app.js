(function () {
  const state = {
    links: Array.isArray(window.INITIAL_LINKS) ? window.INITIAL_LINKS : [],
    selectedCode: null,
  };

  const form = document.getElementById("shorten-form");
  const urlInput = document.getElementById("url-input");
  const submitBtn = document.getElementById("submit-btn");
  const formError = document.getElementById("form-error");

  const passEmpty = document.getElementById("pass-empty");
  const passContent = document.getElementById("pass-content");
  const passClickCount = document.getElementById("pass-click-count");
  const passQrImg = document.getElementById("pass-qr-img");
  const passShortCode = document.getElementById("pass-short-code");
  const passOriginalUrl = document.getElementById("pass-original-url");
  const passCopyBtn = document.getElementById("pass-copy-btn");
  const passOpenBtn = document.getElementById("pass-open-btn");
  const passDownloadBtn = document.getElementById("pass-download-btn");

  const totalLinksEl = document.getElementById("total-links-count");
  const totalClicksEl = document.getElementById("total-clicks-count");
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
  }

  function renderActivePass(link) {
    if (!link) {
      state.selectedCode = null;
      passEmpty.hidden = false;
      passContent.hidden = true;
      return;
    }

    state.selectedCode = link.code;
    passEmpty.hidden = true;
    passContent.hidden = false;
    passClickCount.textContent = String(link.clicks);
    passShortCode.textContent = "/r/" + link.code;
    passOriginalUrl.textContent = link.originalUrl.replace(/^https?:\/\//, "");
    passOriginalUrl.title = link.originalUrl;
    passQrImg.src = "/qr/" + encodeURIComponent(link.code);
    passQrImg.alt = "QR code pour /r/" + link.code;
    passOpenBtn.href = "/r/" + encodeURIComponent(link.code);
    passDownloadBtn.href = "/qr/" + encodeURIComponent(link.code) + "?download=1";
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

      const tdCode = document.createElement("td");
      tdCode.className = "cell-code";
      const anchor = document.createElement("a");
      anchor.href = "/r/" + encodeURIComponent(link.code);
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.className = "short-link";
      anchor.textContent = "/r/" + link.code;
      anchor.addEventListener("click", () => {
        window.setTimeout(refreshLinks, 600);
      });
      tdCode.appendChild(anchor);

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
      copyBtn.addEventListener("click", () => {
        copyText(link.shortUrl, "Lien /r/" + link.code + " copié");
      });

      const qrBtn = document.createElement("button");
      qrBtn.type = "button";
      qrBtn.className = "link-action link-action-emerald";
      qrBtn.textContent = "QR code";
      qrBtn.addEventListener("click", () => {
        renderActivePass(link);
        renderTable();
        window.scrollTo({ top: 180, behavior: "smooth" });
      });

      tdActions.appendChild(copyBtn);
      tdActions.appendChild(qrBtn);

      tr.appendChild(tdCode);
      tr.appendChild(tdUrl);
      tr.appendChild(tdClicks);
      tr.appendChild(tdActions);
      tbody.appendChild(tr);
    }
  }

  async function refreshLinks() {
    try {
      const response = await fetch("/api/links");
      if (!response.ok) return;
      const data = await response.json();
      state.links = Array.isArray(data.links) ? data.links : [];
      updateSummaryCounts();
      renderTable();

      const active =
        state.links.find((item) => item.code === state.selectedCode) || state.links[0] || null;
      renderActivePass(active);
    } catch {
      // Ignorer les erreurs réseau temporaires lors du rafraîchissement
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearError();

    const value = urlInput.value.trim();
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
        body: JSON.stringify({ url: value }),
      });
      const data = await response.json();
      if (!response.ok) {
        showError(data.error || "Impossible de raccourcir cette URL.");
        return;
      }

      const created = data.link;
      state.links = [created, ...state.links];
      urlInput.value = "";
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
  }
})();