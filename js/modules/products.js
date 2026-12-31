/* ============================================================
   products.js — Complete product management
   SKU · barcode · image · multi-price · units · variants ·
   stock levels · tax · expiry · batch
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  const UNITS = ["Piece","Kilogram","Gram","Litre","Millilitre","Packet","Carton","Dozen","Box","Custom"];

  function render(root) {
    if (!global.Auth.can("products.view")) { root.innerHTML = UI.emptyState("Access restricted", "You cannot view products.", "shield"); return; }
    const canManage = global.Auth.can("products.manage");
    let search = "", cat = "all", page = 1, per = 12;

    function rows() {
      let r = DB.listColl("products");
      if (cat !== "all") r = r.filter((p) => p.categoryId === cat);
      if (search) { const q = search.toLowerCase(); r = r.filter((p) => (p.name||"").toLowerCase().includes(q) || (p.sku||"").toLowerCase().includes(q) || (p.barcode||"").toLowerCase().includes(q)); }
      return r;
    }
    function draw() {
      const r = rows();
      const pg = UI.paginate(r, page, per);
      root.innerHTML = `
        <div class="page-head"><h1>Products</h1><div class="spacer"></div>
          ${canManage ? `<button class="btn btn-primary" id="addBtn">${UI.icon("plus",15)} Add Product</button>` : ""}
        </div>
        <div class="toolbar">
          <select class="filter-input" id="catFilter" style="max-width:190px">
            <option value="all">All categories</option>${DB.listColl("categories").map((c) => `<option value="${c.id}" ${cat===c.id?"selected":""}>${c.name}</option>`).join("")}
          </select>
          <input class="filter-input" id="searchInput" placeholder="Search name, SKU or barcode…">
          <div class="spacer"></div>
          <span class="muted small">${r.length} product(s)</span>
        </div>
        ${r.length ? `<div class="table-wrap"><table class="tbl">
          <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th class="t-right">Cost</th><th class="t-right">Price</th><th class="t-right">Stock</th><th>Status</th><th class="t-right"></th></tr></thead>
          <tbody>${pg.items.map((p) => row(p)).join("")}</tbody></table></div>`
          : UI.emptyState("No products", "Add products to start billing at the POS.", "box")}
        ${pg.total > 1 ? `<div class="flex center gap-1 mt-2"><button class="btn btn-sm btn-ghost" data-page="${pg.page-1}" ${pg.page===1?"disabled":""}>Prev</button><span class="muted small">${pg.page}/${pg.total}</span><button class="btn btn-sm btn-ghost" data-page="${pg.page+1}" ${pg.page===pg.total?"disabled":""}>Next</button></div>` : ""}`;

      root.querySelector("#addBtn") && (root.querySelector("#addBtn").onclick = () => openForm(null));
      root.querySelector("#catFilter").onchange = (e) => { cat = e.target.value; page = 1; draw(); };
      root.querySelector("#searchInput").oninput = (e) => { search = e.target.value; page = 1; draw(); };
      root.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => openForm(b.dataset.edit));
      root.querySelectorAll("[data-del]").forEach((b) => b.onclick = onDelete);
      root.querySelectorAll("[data-page]").forEach((b) => b.onclick = () => { page = +b.dataset.page; draw(); });
    }
    function row(p) {
      const cat = DB.getRecord("categories", p.categoryId);
      const low = Core.num(p.stock) <= Core.num(p.minStock) && Core.num(p.minStock) > 0;
      const out = Core.num(p.stock) <= 0;
      const img = p.image ? `<img src="${p.image}" style="width:34px;height:34px;border-radius:6px;object-fit:cover">` : `<span class="muted">${UI.icon("package",16)}</span>`;
      return `<tr>
        <td><div class="flex gap-1 center"><div style="width:34px;height:34px;border-radius:6px;background:var(--surface-2);display:grid;place-items:center;overflow:hidden">${img}</div>
          <div><div class="bold">${Core.escapeHtml(p.name)}</div><div class="muted small">${Core.escapeHtml(p.unit||"")}${p.barcode?` · ${Core.escapeHtml(p.barcode)}`:""}</div></div></div></td>
        <td class="mono">${Core.escapeHtml(p.sku || "—")}</td>
        <td>${cat ? Core.escapeHtml(cat.name) : '<span class="muted">—</span>'}</td>
        <td class="t-right">${Core.money(p.cost)}</td>
        <td class="t-right bold">${Core.money(p.price)}</td>
        <td class="t-right">${Core.num(p.stock)} ${Core.escapeHtml(p.unit||"")}</td>
        <td>${out ? '<span class="pill red">Out</span>' : low ? '<span class="pill amber">Low</span>' : p.status==="archived" ? '<span class="pill gray">Archived</span>' : '<span class="pill green">Active</span>'}</td>
        <td class="t-right"><div class="actions">
          ${canManage ? `<button class="act" data-edit="${p.id}" title="Edit">${UI.icon("edit",15)}</button>
          <button class="act danger" data-del="${p.id}" title="Archive">${UI.icon("archive",15)}</button>` : ""}
        </div></td></tr>`;
    }
    async function onDelete(e) {
      const id = e.target.closest("[data-del]").dataset.del;
      const p = DB.getRecord("products", id);
      const ok = await UI.confirm({ title: "Archive Product", message: "Archive " + p.name + "? It will be hidden from billing but kept for history.", confirmText: "Archive" });
      if (!ok) return;
      await DB.transaction(() => DB.update("products", id, { status: "archived" }), { intent: "products" });
      UI.toast("Archived.", "success"); draw();
    }

    function openForm(id) {
      const p = id ? DB.getRecord("products", id) : null;
      const v = p || {};
      const m = UI.modal({ title: p ? "Edit Product" : "Add Product", wide: true,
        body: `
        <div class="form-grid">
          <div class="field"><label>Product Name <span class="req">*</span></label><input class="input" id="p_name" value="${Core.escapeHtml(v.name||"")}"></div>
          <div class="field"><label>Category</label><select class="select" id="p_cat">${DB.listColl("categories").map((c) => `<option value="${c.id}" ${v.categoryId===c.id?"selected":""}>${c.name}</option>`).join("") || '<option value="">— none —</option>'}</select></div>
          <div class="field"><label>SKU</label><div class="flex gap-1"><input class="input" id="p_sku" value="${Core.escapeHtml(v.sku||"")}" placeholder="auto"><button class="btn btn-ghost btn-sm" id="genSku">Auto</button></div></div>
          <div class="field"><label>Barcode</label><div class="flex gap-1"><input class="input" id="p_bar" value="${Core.escapeHtml(v.barcode||"")}" placeholder="scan or auto"><button class="btn btn-ghost btn-sm" id="genBar">${UI.icon("barcode",14)} Gen</button></div></div>
          <div class="field"><label>Cost Price</label><input class="input" type="number" step="0.01" min="0" id="p_cost" value="${v.cost||0}"></div>
          <div class="field"><label>Selling Price <span class="req">*</span></label><input class="input" type="number" step="0.01" min="0" id="p_price" value="${v.price||0}"></div>
          <div class="field"><label>Wholesale Price</label><input class="input" type="number" step="0.01" min="0" id="p_ws" value="${v.wholesalePrice||0}"></div>
          <div class="field"><label>Retail Price</label><input class="input" type="number" step="0.01" min="0" id="p_rt" value="${v.retailPrice||0}"></div>
          <div class="field"><label>Base Unit</label><select class="select" id="p_unit">${UNITS.map((u)=>`<option ${v.unit===u?"selected":""}>${u}</option>`).join("")}</select></div>
          <div class="field"><label>Tax Rate % (blank = default)</label><input class="input" type="number" step="0.01" min="0" id="p_tax" value="${v.taxRate!=null?v.taxRate:""}"></div>
          <div class="field"><label>Current Stock</label><input class="input" type="number" step="0.01" min="0" id="p_stock" value="${v.stock!=null?v.stock:0}"></div>
          <div class="field"><label>Min Stock Level</label><input class="input" type="number" step="1" min="0" id="p_min" value="${v.minStock||0}"></div>
          <div class="field"><label>Max Stock Level</label><input class="input" type="number" step="1" min="0" id="p_max" value="${v.maxStock||0}"></div>
          <div class="field"><label>Expiry Date</label><input class="input" type="date" id="p_exp" value="${(v.expiryDate||"").slice(0,10)}"></div>
          <div class="field"><label>Batch No.</label><input class="input" id="p_batch" value="${Core.escapeHtml(v.batchNo||"")}"></div>
        </div>
        <div class="field full"><label>Product Image</label>
          <div class="flex center gap-2 mt-1"><div class="logo-prev" id="p_img" style="width:64px;height:64px">${v.image?`<img src="${v.image}">`:UI.icon("image",22)}</div>
          <div><input type="file" id="p_img_in" accept="image/*" style="font-size:12px"><div class="help">Max 200KB</div></div></div></div>
        <div class="divider"></div>
        <details><summary class="bold" style="cursor:pointer">Alternate Units &amp; Variants</summary>
          <div class="mt-2">
            <div class="muted small mb-1">Alternate selling units (factor multiplies the base price & stock):</div>
            <div id="unitsWrap">${(v.units||[]).map((u,i)=>unitRow(u,i)).join("")}</div>
            <button class="btn btn-ghost btn-sm mt-1" id="addUnit">${UI.icon("plus",13)} Add Unit</button>
            <div class="muted small mb-1 mt-2">Product variants:</div>
            <div id="varWrap">${(v.variants||[]).map((vr,i)=>varRow(vr,i)).join("")}</div>
            <button class="btn btn-ghost btn-sm mt-1" id="addVar">${UI.icon("plus",13)} Add Variant</button>
          </div>
        </details>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="saveProd">${UI.icon("save",15)} Save Product</button>` });

      m.body.querySelector("#genSku").onclick = () => { m.body.querySelector("#p_sku").value = "SKU-" + Math.floor(1000 + Math.random()*9000); };
      m.body.querySelector("#genBar").onclick = () => { m.body.querySelector("#p_bar").value = Core.genBarcode(DB.currentContext().ws.settings.barcode.prefix); };
      const imgPrev = m.body.querySelector("#p_img");
      if (v.image) imgPrev.dataset.val = v.image;
      const imgIn = m.body.querySelector("#p_img_in");
      imgIn.onchange = (e) => { const f = e.target.files[0]; if (!f) return; if (f.size>200*1024){UI.toast("Image too large","error");return;} const rd=new FileReader(); rd.onload=()=>{m.body.querySelector("#p_img").innerHTML=`<img src="${rd.result}">`; m.body.querySelector("#p_img").dataset.val=rd.result;}; rd.readAsDataURL(f); };
      m.body.querySelector("#addUnit").onclick = () => { const w=m.body.querySelector("#unitsWrap"); const i=w.children.length; w.insertAdjacentHTML("beforeend", unitRow({name:"",factor:1}, i)); };
      m.body.querySelector("#addVar").onclick = () => { const w=m.body.querySelector("#varWrap"); const i=w.children.length; w.insertAdjacentHTML("beforeend", varRow({name:"",price:0,cost:0,stock:0,sku:"",barcode:""}, i)); };
      m.body.addEventListener("click", (e) => {
        const ru = e.target.closest("[data-rmu]");
        const rv = e.target.closest("[data-rmv]");
        if (ru) ru.closest("[data-unit]").remove();
        if (rv) rv.closest("[data-var]").remove();
      });
      m.body.querySelector("#saveProd").onclick = () => saveForm(p, m);
    }

    function unitRow(u, i) {
      return `<div class="flex gap-1 center mb-1" data-unit>
        <input class="input" style="width:120px" placeholder="Unit (e.g. g)" value="${Core.escapeHtml(u.name||"")}" data-u="name">
        <input class="input" style="width:90px" type="number" step="0.0001" placeholder="Factor" value="${u.factor||1}" data-u="factor">
        <button class="link-btn" data-rmu>remove</button></div>`;
    }
    function varRow(vr, i) {
      return `<div class="flex gap-1 center mb-1 wrap" data-var>
        <input class="input" style="width:110px" placeholder="Variant" value="${Core.escapeHtml(vr.name||"")}" data-v="name">
        <input class="input" style="width:90px" placeholder="SKU" value="${Core.escapeHtml(vr.sku||"")}" data-v="sku">
        <input class="input" style="width:90px" type="number" step="0.01" placeholder="Price" value="${vr.price||0}" data-v="price">
        <input class="input" style="width:80px" type="number" step="0.01" placeholder="Cost" value="${vr.cost||0}" data-v="cost">
        <input class="input" style="width:70px" type="number" step="1" placeholder="Stock" value="${vr.stock||0}" data-v="stock">
        <button class="link-btn" data-rmv>remove</button></div>`;
    }

    async function saveForm(p, m) {
      const b = m.body;
      const name = b.querySelector("#p_name").value.trim();
      const price = Core.num(b.querySelector("#p_price").value);
      if (!name) { UI.toast("Product name is required.", "warning"); return; }
      if (price <= 0) { UI.toast("Selling price must be greater than zero.", "warning"); return; }
      const units = Array.from(b.querySelectorAll("[data-unit]")).map((row) => ({ name: row.querySelector('[data-u="name"]').value.trim(), factor: Core.num(row.querySelector('[data-u="factor"]').value) })).filter((u) => u.name);
      const variants = Array.from(b.querySelectorAll("[data-var]")).map((row) => ({
        name: row.querySelector('[data-v="name"]').value.trim(),
        sku: row.querySelector('[data-v="sku"]').value.trim(),
        price: Core.num(row.querySelector('[data-v="price"]').value),
        cost: Core.num(row.querySelector('[data-v="cost"]').value),
        stock: Core.num(row.querySelector('[data-v="stock"]').value),
        barcode: "", unit: b.querySelector("#p_unit").value,
      })).filter((v) => v.name);
      const rec = {
        name, categoryId: b.querySelector("#p_cat").value || null,
        sku: b.querySelector("#p_sku").value.trim() || ("SKU-" + Math.floor(1000 + Math.random()*9000)),
        barcode: b.querySelector("#p_bar").value.trim() || Core.genBarcode(DB.currentContext().ws.settings.barcode.prefix),
        cost: Core.num(b.querySelector("#p_cost").value), price,
        wholesalePrice: Core.num(b.querySelector("#p_ws").value),
        retailPrice: Core.num(b.querySelector("#p_rt").value),
        unit: b.querySelector("#p_unit").value,
        taxRate: b.querySelector("#p_tax").value === "" ? null : Core.num(b.querySelector("#p_tax").value),
        stock: Core.num(b.querySelector("#p_stock").value),
        minStock: Core.num(b.querySelector("#p_min").value),
        maxStock: Core.num(b.querySelector("#p_max").value),
        expiryDate: b.querySelector("#p_exp").value ? new Date(b.querySelector("#p_exp").value + "T00:00:00").toISOString() : null,
        batchNo: b.querySelector("#p_batch").value.trim(),
        image: b.querySelector("#p_img").dataset.val || p?.image || null,
        units, variants, status: "active",
      };
      await DB.transaction(() => {
        if (p) {
          const oldStock = Core.num(p.stock);
          DB.update("products", p.id, rec);
          if (oldStock !== rec.stock) {
            DB.insert("stockMovements", { id: DB.uid("sm"), date: new Date().toISOString(), productId: p.id, productName: p.name, type: "adjustment", qty: rec.stock - oldStock, reason: "Product edit adjustment", ref: p.sku, by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
          }
          DB.logActivity("product", "Updated product " + name);
        } else {
          rec.id = DB.uid("prod"); rec.createdAt = new Date().toISOString();
          DB.insert("products", rec);
          if (rec.stock > 0) DB.insert("stockMovements", { id: DB.uid("sm"), date: new Date().toISOString(), productId: rec.id, productName: name, type: "opening", qty: rec.stock, reason: "Opening stock", ref: rec.sku, by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
          DB.logActivity("product", "Added product " + name);
          UI.notify("sale", "Product added", name + " is now available at the POS", "products");
        }
      }, { intent: "products" });
      UI.toast(p ? "Product updated." : "Product added.", "success");
      m.close(); draw();
    }

    draw();
  }

  global.App.register({ id: "products", title: "Products", icon: "products", roles: ["products.view"], render });
})(window);
