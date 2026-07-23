(() => {
  "use strict";

  const RATES_KEY = "preciove.rates.v1";
  const USD_URL = "https://ve.dolarapi.com/v1/dolares/oficial";
  const EUR_URL = "https://ve.dolarapi.com/v1/euros/oficial";

  /** @type {{ usdToVes: number, eurToVes: number, updatedAt: string } | null} */
  let rates = null;
  let stream = null;
  let recognizing = false;

  const $ = (id) => document.getElementById(id);
  const ratesLine = $("ratesLine");
  const globalError = $("globalError");
  const resultCard = $("resultCard");
  const resultMain = $("resultMain");
  const resultAll = $("resultAll");
  const resultAllExtra = $("resultAllExtra");
  const fromCurrency = $("fromCurrency");
  const amountInput = $("amountInput");

  // —— Parsers ——
  function parseAmount(raw) {
    const cleaned = String(raw)
      .trim()
      .replace(/[^0-9.,]/g, "");
    if (!cleaned) return null;

    const multiVe = /^(\d{1,3}(?:,\d{3})+)(?:,(\d{1,2}))$/.exec(cleaned);
    if (multiVe) return Number(`${multiVe[1].replace(/,/g, "")}.${multiVe[2]}`);
    const multiInt = /^(\d{1,3}(?:,\d{3})+)$/.exec(cleaned);
    if (multiInt) return Number(multiInt[1].replace(/,/g, ""));

    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    let normalized;
    if (lastComma >= 0 && lastDot >= 0) {
      normalized =
        lastComma > lastDot
          ? cleaned.replace(/\./g, "").replace(",", ".")
          : cleaned.replace(/,/g, "");
    } else if (lastComma >= 0) {
      const decimals = cleaned.length - lastComma - 1;
      normalized =
        decimals >= 1 && decimals <= 2
          ? cleaned.replace(",", ".")
          : cleaned.replace(/,/g, "");
    } else if (lastDot >= 0) {
      const decimals = cleaned.length - lastDot - 1;
      if (/^\d{1,3}(?:\.\d{3})+\.\d{2}$/.test(cleaned)) {
        const withoutLast = cleaned.slice(0, lastDot).replace(/\./g, "");
        normalized = `${withoutLast}.${cleaned.slice(lastDot + 1)}`;
      } else if (decimals >= 1 && decimals <= 2) {
        normalized = cleaned;
      } else {
        normalized = cleaned.replace(/\./g, "");
      }
    } else {
      normalized = cleaned;
    }
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  }

  const UNITS = {
    cero: 0, uno: 1, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
    seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
    trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
    dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintidos: 22,
    veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26,
    veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30,
    cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80,
    noventa: 90,
  };
  const HUNDREDS = {
    doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500,
    seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900,
  };
  const NOISE = new Set([
    "bolivar", "bolivares", "dolar", "dolares", "euro", "euros", "usd", "eur",
    "bs", "por", "favor", "precio", "son", "vale", "es", "el", "la", "los", "las",
  ]);

  function stripAccents(s) {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function detectCurrency(text) {
    const t = stripAccents(text.toLowerCase());
    if (/\bbolivar|\bbolivares|\bbs\b|\bves\b/.test(t)) return "VES";
    if (/\$|\busd\b|\bdolar|\bdolares|\bdollar/.test(t)) return "USD";
    if (/€|\beur\b|\beuro|\beuros/.test(t)) return "EUR";
    return null;
  }

  function parseIntegerPhrase(phrase) {
    if (!phrase.trim()) return 0;
    const tokens = phrase.split(/\s+/).filter((t) => t && t !== "y" && t !== "de");
    if (!tokens.length) return 0;
    let total = 0;
    let current = 0;
    let saw = false;
    for (const token of tokens) {
      if (UNITS[token] != null) {
        current += UNITS[token];
        saw = true;
      } else if (token === "cien" || token === "ciento") {
        current += 100;
        saw = true;
      } else if (HUNDREDS[token] != null) {
        current += HUNDREDS[token];
        saw = true;
      } else if (token === "mil") {
        if (current === 0) current = 1;
        total += current * 1000;
        current = 0;
        saw = true;
      } else if (token === "millon" || token === "millones") {
        if (current === 0) current = 1;
        total += current * 1_000_000;
        current = 0;
        saw = true;
      } else if (/^\d+$/.test(token)) {
        current += Number(token);
        saw = true;
      }
    }
    total += current;
    return saw ? total : null;
  }

  function parseSpoken(spoken, fallback = "VES") {
    const raw = stripAccents(spoken.trim().toLowerCase());
    if (!raw) return null;
    const currency = detectCurrency(raw) || fallback;

    const digitTokens = [...raw.matchAll(/\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g)]
      .map((m) => m[0])
      .sort((a, b) => b.length - a.length);
    for (const token of digitTokens) {
      const n = parseAmount(token);
      if (n != null && n > 0) return { amount: n, currency };
    }

    let work = raw
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .filter((t) => t && !NOISE.has(t))
      .join(" ");
    if (!work) return null;
    const parts = work.split(/\b(?:coma|con|punto)\b/);
    const integerPart = parseIntegerPhrase(parts[0].trim());
    if (integerPart == null) return null;
    let cents = 0;
    if (parts.length > 1) {
      const asInt = parseIntegerPhrase(parts[1].trim()) || 0;
      cents = asInt < 10 ? asInt * 10 : asInt < 100 ? asInt : asInt % 100;
    }
    const amount = integerPart + cents / 100;
    return amount > 0 ? { amount, currency } : null;
  }

  function parseOcrPrice(ocrText) {
    if (!ocrText || !ocrText.trim()) return null;
    const AMOUNT =
      "([0-9]{1,3}(?:\\.[0-9]{3})+,[0-9]{1,2}|[0-9]{1,3}(?:,[0-9]{3})+\\.[0-9]{1,2}|[0-9]+[.,][0-9]{1,2}|[0-9]{1,3}(?:\\.[0-9]{3})+|[0-9]+)";
    const patterns = [
      { re: new RegExp(`\\bbs\\.?\\s*${AMOUNT}`, "gi"), cur: "VES" },
      { re: new RegExp(`${AMOUNT}\\s*bs\\.?\\b`, "gi"), cur: "VES" },
      { re: new RegExp(`(?:\\$|usd)\\s*${AMOUNT}`, "gi"), cur: "USD" },
      { re: new RegExp(`(?:eur|euro|euros|€)\\s*${AMOUNT}`, "gi"), cur: "EUR" },
    ];
    const found = [];
    for (const { re, cur } of patterns) {
      for (const m of ocrText.matchAll(re)) {
        const amount = parseAmount(m[1]);
        if (amount != null && amount > 0) found.push({ amount, currency: cur });
      }
    }
    if (found.length) return found[0];

    const loose = ocrText.match(
      /\d{1,3}(?:[.\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/
    );
    if (loose) {
      const amount = parseAmount(loose[0]);
      if (amount != null && amount > 0) {
        return { amount, currency: detectCurrency(ocrText) || "VES" };
      }
    }
    return null;
  }

  // —— Format & convert ——
  function fmt(n, currency) {
    const locale = "es-VE";
    try {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: currency === "VES" ? "VES" : currency,
        maximumFractionDigits: 2,
      }).format(n);
    } catch {
      const s = n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return currency === "VES" ? `Bs. ${s}` : `${currency} ${s}`;
    }
  }

  function convert(amount, currency) {
    if (!rates) throw new Error("Sin tasas. Conéctate una vez para descargarlas.");
    const ves =
      currency === "VES"
        ? amount
        : currency === "USD"
          ? amount * rates.usdToVes
          : amount * rates.eurToVes;
    return {
      ves,
      usd: ves / rates.usdToVes,
      eur: ves / rates.eurToVes,
      input: { amount, currency },
    };
  }

  function renderTriplet(target, r) {
    if (!target) return;
    target.innerHTML = `
      <div><span>Bolívares</span><strong>${fmt(r.ves, "VES")}</strong></div>
      <div><span>Dólares</span><strong>${fmt(r.usd, "USD")}</strong></div>
      <div><span>Euros</span><strong>${fmt(r.eur, "EUR")}</strong></div>
    `;
  }

  function clearLiveResult() {
    if (!resultAll) return;
    resultAll.innerHTML = `
      <div><span>Bolívares</span><strong>—</strong></div>
      <div><span>Dólares</span><strong>—</strong></div>
      <div><span>Euros</span><strong>—</strong></div>
    `;
  }

  function showResult(amount, currency, { fromWrite = false } = {}) {
    hideError();
    const r = convert(amount, currency);
    renderTriplet(resultAll, r);
    if (!fromWrite) {
      resultCard.classList.remove("hidden");
      resultMain.textContent = `${fmt(r.input.amount, r.input.currency)} →`;
      renderTriplet(resultAllExtra, r);
    } else {
      resultCard.classList.add("hidden");
    }
  }

  function liveConvertFromWrite() {
    const raw = amountInput.value.trim();
    if (!raw) {
      clearLiveResult();
      hideError();
      return;
    }
    const amount = parseAmount(raw);
    if (amount == null || amount < 0) {
      clearLiveResult();
      return;
    }
    try {
      showResult(amount, fromCurrency.value, { fromWrite: true });
    } catch (e) {
      clearLiveResult();
      showError(e.message);
    }
  }

  function showError(msg) {
    globalError.textContent = msg;
    globalError.classList.remove("hidden");
  }
  function hideError() {
    globalError.classList.add("hidden");
  }

  function updateRatesLine() {
    if (!rates) {
      ratesLine.textContent = "Sin tasas guardadas";
      return;
    }
    const when = rates.updatedAt
      ? new Date(rates.updatedAt).toLocaleString("es-VE", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";
    ratesLine.textContent = `USD ${rates.usdToVes.toLocaleString("es-VE", { maximumFractionDigits: 2 })} · EUR ${rates.eurToVes.toLocaleString("es-VE", { maximumFractionDigits: 2 })} · ${when}`;
  }

  async function loadRates(force = false) {
    const cached = localStorage.getItem(RATES_KEY);
    if (cached && !force) {
      try {
        rates = JSON.parse(cached);
        updateRatesLine();
      } catch {
        /* ignore */
      }
    }
    try {
      const [usdRes, eurRes] = await Promise.all([fetch(USD_URL), fetch(EUR_URL)]);
      if (!usdRes.ok || !eurRes.ok) throw new Error("API");
      const usd = await usdRes.json();
      const eur = await eurRes.json();
      const usdToVes = Number(usd.promedio);
      const eurToVes = Number(eur.promedio);
      if (!(usdToVes > 0 && eurToVes > 0)) throw new Error("Tasas inválidas");
      rates = {
        usdToVes,
        eurToVes,
        updatedAt: usd.fechaActualizacion || new Date().toISOString(),
      };
      localStorage.setItem(RATES_KEY, JSON.stringify(rates));
      updateRatesLine();
      hideError();
    } catch {
      if (!rates) {
        showError("No se pudieron descargar las tasas. Revisa la conexión.");
      } else {
        ratesLine.textContent += " (offline)";
      }
    }
  }

  // —— Tabs ——
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`panel-${btn.dataset.mode}`).classList.add("active");
      if (btn.dataset.mode !== "camera") stopCamera();
      if (btn.dataset.mode !== "voice") stopVoice();
    });
  });

  // —— Write (live, like Android) ——
  amountInput.addEventListener("input", liveConvertFromWrite);
  amountInput.addEventListener("change", liveConvertFromWrite);

  document.querySelectorAll(".pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      fromCurrency.value = btn.dataset.currency;
      liveConvertFromWrite();
    });
  });

  amountInput.addEventListener("focus", () => {
    // Keep the live result above the iPhone keyboard.
    requestAnimationFrame(() => {
      $("liveResult")?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  });

  $("btnRefresh").addEventListener("click", () => {
    loadRates(true).then(() => liveConvertFromWrite());
  });

  // —— Camera ——
  async function startCamera() {
    const status = $("ocrStatus");
    try {
      if (!window.isSecureContext) {
        status.textContent =
          "La cámara requiere HTTPS. Abre la app desde el enlace seguro que te compartan.";
        return;
      }
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      const video = $("video");
      video.srcObject = stream;
      await video.play();
      $("btnCapture").disabled = false;
      status.textContent = "Cámara lista. Centra el precio y captura.";
    } catch (e) {
      status.textContent =
        "No se pudo abrir la cámara. En iPhone usa Safari y permite el acceso.";
      console.warn(e);
    }
  }

  function stopCamera() {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    $("video").srcObject = null;
    $("btnCapture").disabled = true;
  }

  $("btnStartCam").addEventListener("click", startCamera);

  $("btnCapture").addEventListener("click", async () => {
    const status = $("ocrStatus");
    const video = $("video");
    if (!video.videoWidth) {
      status.textContent = "Espera a que la cámara cargue.";
      return;
    }
    status.textContent = "Leyendo precio…";
    const canvas = $("captureCanvas");
    const w = video.videoWidth;
    const h = video.videoHeight;
    // ROI roughly matching CSS frame: left 12%, width 76%, top 38%, height 14%
    const sx = Math.floor(w * 0.12);
    const sy = Math.floor(h * 0.38);
    const sw = Math.floor(w * 0.76);
    const sh = Math.floor(h * 0.14);
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);

    try {
      if (typeof Tesseract === "undefined") {
        status.textContent = "OCR no disponible (sin conexión al cargar).";
        return;
      }
      const { data } = await Tesseract.recognize(canvas, "spa+eng", {
        tessedit_char_whitelist: "0123456789.,$€BsUSDEur ",
      });
      const text = (data && data.text) || "";
      const price = parseOcrPrice(text);
      if (!price) {
        status.textContent = text.trim()
          ? `No encontré un precio claro. Leí: «${text.trim().slice(0, 60)}»`
          : "No se leyó texto. Acerca más el precio y vuelve a intentar.";
        return;
      }
      status.textContent = `Detectado: ${price.amount} ${price.currency}`;
      showResult(price.amount, price.currency);
    } catch (e) {
      status.textContent = "Error al leer. Prueba otra vez con más luz.";
      console.warn(e);
    }
  });

  // —— Voice ——
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;

  function stopVoice() {
    recognizing = false;
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        /* ignore */
      }
    }
    $("btnVoice").textContent = "🎤 Escuchar";
  }

  $("btnVoice").addEventListener("click", () => {
    const status = $("voiceStatus");
    const heard = $("voiceHeard");
    if (!SpeechRecognition) {
      status.textContent =
        "Este navegador no soporta dictado. En iPhone prueba Safari actualizado, o usa Escribir / Cámara.";
      return;
    }
    if (recognizing) {
      stopVoice();
      status.textContent = "Detenido.";
      return;
    }
    recognition = new SpeechRecognition();
    recognition.lang = "es-VE";
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;
    recognizing = true;
    $("btnVoice").textContent = "⏹ Detener";
    status.textContent = "Escuchando… di el precio.";
    heard.textContent = "";

    recognition.onresult = (event) => {
      const transcript = [...event.results]
        .map((r) => r[0].transcript)
        .join(" ")
        .trim();
      heard.textContent = `Oí: «${transcript}»`;
      const parsed = parseSpoken(transcript, "USD");
      if (!parsed) {
        status.textContent = "No entendí el monto. Di por ejemplo «cincuenta dólares».";
        return;
      }
      status.textContent = "Listo.";
      try {
        showResult(parsed.amount, parsed.currency);
      } catch (e) {
        showError(e.message);
      }
    };
    recognition.onerror = (event) => {
      recognizing = false;
      $("btnVoice").textContent = "🎤 Escuchar";
      const map = {
        "not-allowed": "Permite el micrófono en Ajustes → Safari.",
        "network": "Sin red: en iPhone el dictado suele necesitar internet.",
        "no-speech": "No escuché nada. Intenta de nuevo.",
      };
      status.textContent = map[event.error] || `Error de dictado (${event.error}).`;
    };
    recognition.onend = () => {
      recognizing = false;
      $("btnVoice").textContent = "🎤 Escuchar";
    };
    try {
      recognition.start();
    } catch (e) {
      recognizing = false;
      status.textContent = "No se pudo iniciar el micrófono.";
    }
  });

  // —— SW ——
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  loadRates(false);
})();
