/* Podcast 闖關島：多裝置進度合併（三方合併）
   base   = 上次同步完成時兩邊共同的版本
   local  = 這台裝置現在的進度
   remote = 雲端現在的進度
   規則：數字算「兩邊各自增加的量」再相加（手機答 10 題、電腦答 5 題 → 15 題），
   清單和物件取聯集，某一邊刪掉的東西就刪掉；兩邊都改同一個文字設定時，以這台為準。 */
(function (root) {
  "use strict";
  // 這些欄位不是累加的數字，而是「看過到哪裡／最高紀錄／時間戳」：取較大的
  var MAX_KEYS = { best: 1, updatedAt: 1, v: 1, lvSeen: 1, nearShown: 1, t: 1, ts: 1 };
  // 陣列裡的元素用什麼當身分證
  var ID = {
    listens: function (x) { return x && typeof x === "object" ? "L" + x.ts + "|" + x.ep : null; },
    qlog: function (x) { return x && typeof x === "object" ? "Q" + x.ts + "|" + x.ep : null; },
    leaves: function (x) { return x && typeof x === "object" ? "V" + x.from : null; },
  };
  var CAP = { qlog: 400 };
  var isObj = function (x) { return x !== null && typeof x === "object" && !Array.isArray(x); };
  var same = function (a, b) { return a === b || JSON.stringify(a) === JSON.stringify(b); };
  var clone = function (x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); };

  function mergeNum(key, b, l, r) {
    if (typeof b !== "number") b = 0;
    if (MAX_KEYS[key] || l > 1e11 || r > 1e11) return Math.max(l, r);
    var v = l + r - b;
    return Math.round(v * 1000) / 1000;
  }

  function mergeArr(key, b, l, r) {
    b = Array.isArray(b) ? b : [];
    var idf = ID[key] || function (x) { return JSON.stringify(x); };
    var bIds = {}, lMap = {}, rMap = {}, out = [], used = {};
    b.forEach(function (x) { bIds[idf(x)] = x; });
    l.forEach(function (x) { lMap[idf(x)] = x; });
    r.forEach(function (x) { rMap[idf(x)] = x; });
    var take = function (id) {
      if (used[id]) return;
      var inB = id in bIds, inL = id in lMap, inR = id in rMap;
      if (inB && (!inL || !inR)) { used[id] = 1; return; } // 有一邊刪掉了
      used[id] = 1;
      if (inL && inR) {
        // 同一筆兩邊都有：有物件內容就逐欄合併
        var bx = bIds[id], lx = lMap[id], rx = rMap[id];
        out.push(isObj(lx) && isObj(rx) ? mergeAny(key, inB ? bx : lx, lx, rx) : clone(lx));
      } else out.push(clone(inL ? lMap[id] : rMap[id]));
    };
    l.forEach(function (x) { take(idf(x)); });
    r.forEach(function (x) { take(idf(x)); });
    if (ID[key]) out.sort(function (x, y) { return ((x && (x.ts || x.from)) || 0) > ((y && (y.ts || y.from)) || 0) ? 1 : -1; });
    if (CAP[key] && out.length > CAP[key]) out = out.slice(-CAP[key]);
    return out;
  }

  function mergeObj(b, l, r) {
    b = isObj(b) ? b : {};
    var out = {}, keys = {};
    Object.keys(l).forEach(function (k) { keys[k] = 1; });
    Object.keys(r).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).forEach(function (k) {
      var inB = k in b, inL = k in l, inR = k in r;
      if (inL && inR) { out[k] = mergeAny(k, b[k], l[k], r[k]); return; }
      var has = inL ? l[k] : r[k];
      // 只有一邊有：如果原本就有、另一邊刪掉了，而這邊沒動過 → 刪除；否則保留
      if (inB && same(b[k], has)) return;
      out[k] = clone(has);
    });
    return out;
  }

  function mergeAny(key, b, l, r) {
    if (same(l, r)) return clone(l);
    if (b !== undefined && same(b, l)) return clone(r);
    if (b !== undefined && same(b, r)) return clone(l);
    if (typeof l === "number" && typeof r === "number") return mergeNum(key, b, l, r);
    if (Array.isArray(l) && Array.isArray(r)) return mergeArr(key, b, l, r);
    if (isObj(l) && isObj(r)) return mergeObj(b, l, r);
    if (typeof l === "boolean" && typeof r === "boolean") return l || r;
    if (MAX_KEYS[key] && typeof l === typeof r) return l > r ? l : r;
    return clone(l); // 兩邊都改了文字設定（名字、主題色…）：以這台裝置為準
  }

  /** 三方合併；base 可以是 null（第一次連結時，兩邊的進度全部相加） */
  function merge3(base, local, remote) {
    return mergeObj(isObj(base) ? base : {}, isObj(local) ? local : {}, isObj(remote) ? remote : {});
  }

  var api = { merge3: merge3 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PQMerge = api;
})(typeof self !== "undefined" ? self : this);
