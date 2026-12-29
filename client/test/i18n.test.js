import test from "node:test";
import assert from "node:assert/strict";
import { applyStatic, getLang, localizeName, setLang, t, trServer } from "../src/i18n.js";

function withStorage(store) {
  const original = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  return () => {
    if (original === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = original;
  };
}

test("i18n defaults to English and falls back to the key", () => {
  const restore = withStorage(new Map());
  try {
    setLang("en");
    assert.equal(getLang(), "en");
    assert.equal(t("No players yet."), "No players yet.");
    assert.equal(t("Unknown key stays"), "Unknown key stays");
    assert.equal(t("You win! 🎉"), "You win! 🎉");
  } finally {
    restore();
  }
});

test("i18n switches to Indonesian, substitutes vars, and persists", () => {
  const store = new Map();
  const restore = withStorage(store);
  try {
    setLang("en");
    assert.equal(setLang("id"), "id");
    assert.equal(getLang(), "id");
    assert.equal(store.get("rvp-lang"), "id");
    assert.equal(t("No players yet."), "Belum ada pemain.");
    assert.equal(t("You win! First to {target}.", { target: 10 }), "Kamu menang! Yang pertama mencapai 10.");
    assert.equal(t("Unknown key stays"), "Unknown key stays");
    assert.equal(setLang("fr"), "en", "unknown language falls back to English");
  } finally {
    restore();
  }
});

test("i18n server messages translate both directions and localize bot names", () => {
  const restore = withStorage(new Map());
  try {
    setLang("en");
    assert.equal(trServer("Bot Mudah melangkah."), "Easy Bot moved.");
    assert.equal(trServer("Andi menang dengan 12 kotak!"), "Andi wins with 12 boxes!");
    assert.equal(trServer("Kata Rahasia dimulai! Ronde 1/5: Buah — Manis."), "Secret Word started! Round 1/5: Buah — Manis.");
    assert.equal(trServer("Andi — Ones: 30 poin."), "Andi — Ones: 30 pts.");
    assert.equal(trServer("Andi found a SET in 1.2s · streak x2"), "Andi found a SET in 1.2s · streak x2");
    assert.equal(localizeName("Bot Sulit"), "Hard Bot");
    assert.equal(localizeName("Pemain"), "Player");

    setLang("id");
    assert.equal(trServer("Not a set. Check shape, color, fill, count: each must match all or differ."), "Bukan SET. Cek bentuk, warna, isi, jumlah: tiap fitur harus sama semua atau beda semua.");
    assert.equal(trServer("Only host can start."), "Hanya host yang bisa memulai.");
    assert.equal(trServer("Andi — Ones: 30 poin."), "Andi — Satu: 30 poin.");
    assert.equal(trServer("Andi menang dengan 12 kotak!"), "Andi menang dengan 12 kotak!");
    assert.equal(trServer("Andi wins! First to 10."), "Andi menang! Pertama mencapai 10.");
    assert.equal(localizeName("Player"), "Pemain");
    assert.equal(localizeName("Bot Sedang"), "Bot Sedang");
  } finally {
    setLang("en");
    restore();
  }
});

test("applyStatic translates text nodes and attributes in place", () => {
  const restore = withStorage(new Map());
  const origDoc = globalThis.document;
  const origFilter = globalThis.NodeFilter;
  try {
    setLang("en");
    const textNode = { nodeValue: "  No players yet.  ", parentElement: { closest: () => null } };
    const attrs = { "aria-label": "Mute sound", "data-x": "keep" };
    const el = {
      hasAttribute: (k) => k in attrs,
      getAttribute: (k) => attrs[k],
      setAttribute: (k, v) => { attrs[k] = v; },
    };
    const root = { querySelectorAll: () => [el] };
    globalThis.NodeFilter = { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 };
    globalThis.document = {
      documentElement: { lang: "en" },
      body: root,
      createTreeWalker() {
        let index = -1;
        const nodes = [textNode];
        return {
          get currentNode() { return nodes[index]; },
          nextNode() { index += 1; return index < nodes.length; },
        };
      },
    };
    setLang("id");
    assert.equal(globalThis.document.documentElement.lang, "id");
    assert.equal(textNode.nodeValue, "  Belum ada pemain.  ", "keeps surrounding whitespace");
    assert.equal(attrs["aria-label"], "Matikan suara");
    assert.equal(attrs["data-x"], "keep");
    applyStatic(root);
    assert.equal(textNode.nodeValue, "  Belum ada pemain.  ", "idempotent");
    setLang("en");
    assert.equal(textNode.nodeValue, "  No players yet.  ", "switching back restores English");
    assert.equal(attrs["aria-label"], "Mute sound");
  } finally {
    setLang("en");
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origFilter === undefined) delete globalThis.NodeFilter;
    else globalThis.NodeFilter = origFilter;
    restore();
  }
});

test("i18n is a no-op without a browser document", () => {
  const restore = withStorage(new Map());
  const origDoc = globalThis.document;
  try {
    delete globalThis.document;
    setLang("en");
    assert.doesNotThrow(() => applyStatic());
    assert.doesNotThrow(() => setLang("id"));
    assert.equal(getLang(), "id");
  } finally {
    setLang("en");
    if (origDoc !== undefined) globalThis.document = origDoc;
    restore();
  }
});
