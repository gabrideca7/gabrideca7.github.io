// Two small things: the Times Square video respects reduced motion,
// and the Sentinel page runs the thesis model in the browser.
(() => {
  const IT = (document.documentElement.lang || '').startsWith('it');

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.querySelectorAll('video[autoplay]').forEach((v) => {
      v.removeAttribute('autoplay');
      v.pause();
      v.controls = true;
    });
  }

  const t = IT ? {
    noModel: 'Non riesco a caricare il modello: prova a ricaricare la pagina.',
    empty: 'Scrivi una frase per vedere cosa ne pensa il modello.',
    unknown: 'Nessuna di queste parole è nel vocabolario di 86 parole: il modello sta tirando a indovinare.',
    coinFlip: 'Sul sentiment il modello è quasi a testa o croce: la frase è fuori da quello che ha visto in addestramento.',
    modelLabel: 'Etichetta del modello',
  } : {
    noModel: 'The model could not be loaded. Try reloading the page.',
    empty: 'Type a sentence to see what the model thinks.',
    unknown: 'None of these words are in the 86-word vocabulary, so the model is guessing.',
    coinFlip: 'On sentiment the model is close to a coin flip: this sentence is outside what it saw in training.',
    modelLabel: 'Model label',
  };

  const demo = document.querySelector('[data-sentinel]');
  if (demo) initSentinel(demo);

  async function initSentinel(el) {
    const textarea = el.querySelector('textarea');
    const out = {
      cat: el.querySelector('[data-out="cat"]'),
      catBars: el.querySelector('[data-bars="cat"]'),
      sent: el.querySelector('[data-out="sent"]'),
      sentBars: el.querySelector('[data-bars="sent"]'),
      tokens: el.querySelector('[data-out="tokens"]'),
      warn: el.querySelector('[data-out="warn"]'),
    };
    const LABELS = IT ? {
      'Accoglienza': 'Accoglienza',
      'Cibo/Ristorazione': 'Cibo e ristorazione',
      'Posizione': 'Posizione',
      'Servizi/Wifi': 'Servizi e Wi‑Fi',
      'Positivo': 'Positivo',
      'Negativo': 'Negativo',
    } : {
      'Accoglienza': 'Front desk',
      'Cibo/Ristorazione': 'Food & dining',
      'Posizione': 'Location',
      'Servizi/Wifi': 'Services & Wi‑Fi',
      'Positivo': 'Positive',
      'Negativo': 'Negative',
    };

    let model;
    try {
      const res = await fetch(el.dataset.model);
      model = await res.json();
    } catch {
      out.warn.textContent = t.noModel;
      return;
    }

    // Same tokenizer as scikit-learn's CountVectorizer defaults:
    // lowercase, tokens of 2+ word characters.
    const tokenize = (s) => s.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) || [];

    const vectorize = (tokens, vocab) => {
      const counts = new Map();
      for (const tok of tokens) {
        const i = vocab[tok];
        if (i !== undefined) counts.set(i, (counts.get(i) || 0) + 1);
      }
      return counts;
    };

    const dot = (counts, w) => { let s = 0; for (const [i, c] of counts) s += w[i] * c; return s; };

    const predict = (m, tokens) => {
      const x = vectorize(tokens, m.vocab);
      if (m.classes.length === 2) {
        const z = dot(x, m.coef[0]) + m.intercept[0];
        const p1 = 1 / (1 + Math.exp(-z));
        return m.classes.map((c, k) => ({ c, p: k === 1 ? p1 : 1 - p1 }));
      }
      const z = m.coef.map((w, k) => dot(x, w) + m.intercept[k]);
      const max = Math.max(...z);
      const e = z.map((v) => Math.exp(v - max));
      const sum = e.reduce((a, b) => a + b, 0);
      return m.classes.map((c, k) => ({ c, p: e[k] / sum }));
    };

    const renderBars = (container, probs) => {
      const top = Math.max(...probs.map((r) => r.p));
      container.replaceChildren(...probs
        .slice()
        .sort((a, b) => b.p - a.p)
        .map((r) => {
          const row = document.createElement('div');
          row.className = 'bar' + (r.p === top ? ' is-top' : '');
          const name = document.createElement('span');
          name.textContent = LABELS[r.c] || r.c;
          const track = document.createElement('span');
          track.className = 'bar-track';
          const fill = document.createElement('span');
          fill.className = 'bar-fill';
          fill.style.setProperty('--p', (r.p * 100).toFixed(1));
          track.append(fill);
          const num = document.createElement('span');
          num.className = 'bar-num';
          num.textContent = `${(r.p * 100).toFixed(1)}%`;
          row.append(name, track, num);
          return row;
        }));
    };

    const renderTokens = (raw) => {
      const words = raw.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) || [];
      out.tokens.replaceChildren(...words.map((w) => {
        const span = document.createElement('span');
        span.textContent = w;
        if (model.category.vocab[w] !== undefined) span.className = 'known';
        return span;
      }));
      return words.filter((w) => model.category.vocab[w] !== undefined).length;
    };

    const run = () => {
      const text = textarea.value.trim();
      const tokens = tokenize(text);
      const known = renderTokens(text);
      const cat = predict(model.category, tokens);
      const sent = predict(model.sentiment, tokens);
      const bestCat = cat.reduce((a, b) => (b.p > a.p ? b : a));
      const bestSent = sent.reduce((a, b) => (b.p > a.p ? b : a));
      const showResult = (node, raw) => {
        node.replaceChildren(document.createTextNode(LABELS[raw] || raw));
        // Show the model's own (Italian) label only when it differs from what is displayed.
        if (LABELS[raw] && LABELS[raw] !== raw) {
          const small = document.createElement('small');
          small.textContent = `${t.modelLabel}: ${raw}`;
          node.append(small);
        }
      };
      showResult(out.cat, bestCat.c);
      showResult(out.sent, bestSent.c);
      renderBars(out.catBars, cat);
      renderBars(out.sentBars, sent);

      if (!text) out.warn.textContent = t.empty;
      else if (known === 0) out.warn.textContent = t.unknown;
      else if (bestSent.p < 0.6) out.warn.textContent = t.coinFlip;
      else out.warn.textContent = '';
    };

    let debounce;
    textarea.addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(run, 90); });
    el.querySelectorAll('[data-example]').forEach((b) => b.addEventListener('click', () => {
      textarea.value = b.dataset.example;
      run();
      textarea.focus({ preventScroll: true });
    }));
    run();
  }
})();
