/* ============================================================
   kit.js — Reusable UI building blocks for list/CRUD modules
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI;

  /* Generic form modal. fields: [{name,label,type,options,required,placeholder,min,step,help,full}] */
  function formModal(title, fields, values, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
      const body = `<form id="genForm">` + fields.map((f) => fieldHtml(f, values)).join("") + `</form>`;
      const m = UI.modal({ title, body, foot:
        `<button class="btn btn-ghost" data-close>Cancel</button>
         <button class="btn btn-primary" id="genSave">${UI.icon("save",15)} Save</button>`,
        onClose: () => finish(null) });
      m.body.querySelector("#genSave").onclick = () => {
        const data = readForm(fields, m.body);
        for (const f of fields) {
          if (f.required && (data[f.name] === "" || data[f.name] == null)) {
            UI.toast((f.label || f.name) + " is required.", "warning"); return;
          }
        }
        finish(data); m.close();
      };
      // bind image pickers
      fields.forEach((f) => {
        if (f.type !== "image") return;
        const inp = m.body.querySelector("#f_" + f.name);
        const prev = m.body.querySelector("#prev_" + f.name);
        if (!inp || !prev) return;
        if (values && values[f.name]) prev.dataset.val = values[f.name];
        inp.onchange = (e) => {
          const file = e.target.files[0]; if (!file) return;
          if (file.size > 200 * 1024) { UI.toast("Image too large (max 200KB).", "error"); return; }
          const r = new FileReader();
          r.onload = () => { prev.innerHTML = `<img src="${r.result}">`; prev.dataset.val = r.result; };
          r.readAsDataURL(file);
        };
      });
      setTimeout(() => { const f = m.body.querySelector("input,select,textarea"); if (f) f.focus(); }, 60);
    });
  }

  function fieldHtml(f, values) {
    const v = values && Object.prototype.hasOwnProperty.call(values, f.name) ? values[f.name] : (f.default != null ? f.default : "");
    const full = f.full ? " full" : "";
    let control = "";
    if (f.type === "textarea") {
      control = `<textarea class="input" id="f_${f.name}" rows="${f.rows || 3}" placeholder="${Core.escapeHtml(f.placeholder || "")}">${Core.escapeHtml(v)}</textarea>`;
    } else if (f.type === "select") {
      const options = typeof f.options === "function" ? f.options() : (f.options || []);
      control = `<select class="select" id="f_${f.name}">` +
        (f.placeholder ? `<option value="">${Core.escapeHtml(f.placeholder)}</option>` : "") +
        options.map((o) => `<option value="${Core.escapeHtml(o.value)}" ${String(v) === String(o.value) ? "selected" : ""}>${Core.escapeHtml(o.label)}</option>`).join("") +
        `</select>`;
    } else if (f.type === "checkbox") {
      control = `<label class="checkbox-row"><span class="switch"><input type="checkbox" id="f_${f.name}" ${v ? "checked" : ""}><span class="track"></span></span> ${Core.escapeHtml(f.checkLabel || "")}</label>`;
    } else if (f.type === "image") {
      control = `<div class="flex center gap-2 mt-1"><div class="logo-prev" id="prev_${f.name}" style="width:64px;height:64px">${v ? `<img src="${v}">` : UI.icon("image",22)}</div>
        <div><input type="file" id="f_${f.name}" accept="image/*" style="font-size:12px"><div class="help">Max 200KB</div></div></div>`;
    } else {
      const t = f.type === "number" || f.type === "price" ? "number" : f.type === "date" ? "date" : f.type === "email" ? "email" : f.type === "tel" ? "tel" : f.type === "password" ? "password" : "text";
      const step = f.type === "price" ? "0.01" : (f.step || "");
      const min = f.min != null ? `min="${f.min}"` : "";
      control = `<input class="input" id="f_${f.name}" type="${t}" value="${Core.escapeHtml(v)}" placeholder="${Core.escapeHtml(f.placeholder || "")}" ${step ? `step="${step}"` : ""} ${min}>`;
    }
    return `<div class="field${full}"><label>${Core.escapeHtml(f.label)} ${f.required ? '<span class="req">*</span>' : ""}</label>${control}${f.help ? `<div class="help">${Core.escapeHtml(f.help)}</div>` : ""}</div>`;
  }

  function readForm(fields, body) {
    const data = {};
    fields.forEach((f) => {
      if (f.type === "image") {
        data[f.name] = body.querySelector("#prev_" + f.name) ? body.querySelector("#prev_" + f.name).dataset.val || "" : "";
        return;
      }
      if (f.type === "checkbox") { data[f.name] = body.querySelector("#f_" + f.name).checked; return; }
      let el = body.querySelector("#f_" + f.name);
      let val = el ? el.value : "";
      if (f.type === "number" || f.type === "price") val = Core.num(val);
      data[f.name] = val;
    });
    return data;
  }

  // wire image preview + store dataURL
  function bindImage(fields, body) {
    fields.forEach((f) => {
      if (f.type !== "image") return;
      const inp = body.querySelector("#f_" + f.name);
      const prev = body.querySelector("#prev_" + f.name);
      if (!inp || !prev) return;
      inp.onchange = (e) => {
        const file = e.target.files[0]; if (!file) return;
        if (file.size > 200 * 1024) { UI.toast("Image too large (max 200KB).", "error"); return; }
        const r = new FileReader();
        r.onload = () => { prev.innerHTML = `<img src="${r.result}">`; prev.dataset.val = r.result; };
        r.readAsDataURL(file);
      };
      const existing = body.querySelector("#f_" + f.name + "_existing");
    });
  }

  /* Reusable entity list+CRUD page */
  function entityPage(cfg) {
    return function (root) {
      if (!global.Auth.can(cfg.canView)) { root.innerHTML = UI.emptyState("Access restricted", "You do not have permission to view this section.", "shield"); return; }
      let search = "", page = 1, per = 10;
      const canManage = global.Auth.can(cfg.canManage);

      function allRows() {
        let rows = DB.listColl(cfg.collection);
        if (cfg.beforeRender) rows = cfg.beforeRender(rows);
        if (search) {
          const q = search.toLowerCase();
          rows = rows.filter((r) => cfg.searchFields.some((f) => String(r[f] || "").toLowerCase().includes(q)));
        }
        return rows;
      }

      function draw() {
        const rows = allRows();
        const pg = UI.paginate(rows, page, per);
        const head = cfg.columns.map((c) => ({ t: c.label, cls: c.cls || "" }));
        const bodyRows = pg.items.map((r) => {
          const tds = cfg.columns.map((c) => `<td class="${c.cls || ""}">${c.render ? c.render(r) : Core.escapeHtml(r[c.key] || "")}</td>`).join("");
          const acts = !canManage ? "" :
            `<td class="t-right"><div class="actions">
              ${cfg.rowActions ? cfg.rowActions(r) : ""}
              <button class="act" data-edit="${r.id}" title="Edit">${UI.icon("edit",15)}</button>
              ${cfg.archive ? `<button class="act" data-archive="${r.id}" title="Archive">${UI.icon("archive",15)}</button>` :
                `<button class="act danger" data-del="${r.id}" title="Delete">${UI.icon("trash",15)}</button>`}
            </div></td>`;
          return `<tr>${tds}${acts}</tr>`;
        }).join("");
        const table = UI.table(head, bodyRows);

        root.innerHTML = `
          <div class="page-head"><h1>${cfg.title}</h1><div class="spacer"></div>
            ${canManage ? `<button class="btn btn-primary" id="addBtn">${UI.icon("plus",15)} ${cfg.addLabel || "Add"}</button>` : ""}
          </div>
          <div class="toolbar">
            <input class="filter-input" id="searchInput" placeholder="${cfg.searchPlaceholder || "Search…"}">
            ${cfg.extraToolbar ? cfg.extraToolbar() : ""}
            <div class="spacer"></div>
            <span class="muted small" id="countLabel"></span>
          </div>
          ${rows.length ? table : UI.emptyState(cfg.emptyTitle || "No records", cfg.emptyText || "Add your first record to get started.", cfg.emptyIcon || "box")}
          ${pg.total > 1 ? `<div class="flex center gap-1 mt-2">${pager(pg)}</div>` : ""}`;

        const ci = root.querySelector("#searchInput");
        if (ci) ci.oninput = (e) => { search = e.target.value; page = 1; draw(); };
        root.querySelector("#countLabel") && (root.querySelector("#countLabel").textContent = rows.length + " record(s)");
        root.querySelector("#addBtn") && (root.querySelector("#addBtn").onclick = () => onAdd());
        root.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => onEdit(b.dataset.edit));
        root.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => onDelete(b.dataset.del));
        root.querySelectorAll("[data-archive]").forEach((b) => b.onclick = () => onArchive(b.dataset.archive));
        if (cfg.bindRowActions) cfg.bindRowActions(root, draw);
        root.querySelectorAll("[data-page]").forEach((b) => b.onclick = () => { page = +b.dataset.page; draw(); });
      }

      function pager(pg) {
        let out = "";
        if (pg.page > 1) out += `<button class="btn btn-sm btn-ghost" data-page="${pg.page - 1}">${UI.icon("chevron",14)} Prev</button>`;
        out += `<span class="muted small">Page ${pg.page} of ${pg.total}</span>`;
        if (pg.page < pg.total) out += `<button class="btn btn-sm btn-ghost" data-page="${pg.page + 1}">Next ${UI.icon("chevron",14)}</button>`;
        return out;
      }

      async function onAdd() {
        const values = await formModal(cfg.addTitle || "Add " + cfg.title, cfg.formFields, cfg.defaults || {}, {});
        if (!values) return;
        const rec = Object.assign({ id: DB.uid(cfg.collection.slice(0, 3)), createdAt: new Date().toISOString() }, cfg.makeRecord ? cfg.makeRecord(values) : values);
        await DB.transaction(() => {
          DB.insert(cfg.collection, rec);
          cfg.onChange && cfg.onChange();
        }, { intent: cfg.intent || "crud" });
        UI.toast(cfg.title + " added.", "success"); draw();
      }
      async function onEdit(id) {
        const r = DB.getRecord(cfg.collection, id); if (!r) return;
        const values = await formModal("Edit " + cfg.title, cfg.formFields, r, {});
        if (!values) return;
        const patch = cfg.makeRecord ? cfg.makeRecord(values, r) : values;
        await DB.transaction(() => {
          DB.update(cfg.collection, id, patch);
          cfg.onChange && cfg.onChange();
        }, { intent: cfg.intent || "crud" });
        UI.toast("Saved.", "success"); draw();
      }
      async function onDelete(id) {
        const r = DB.getRecord(cfg.collection, id);
        const ok = await UI.confirm({ title: "Delete", message: "Delete " + (r && (r.name || r.ref || "this record")) + "? This cannot be undone.", danger: true, confirmText: "Delete" });
        if (!ok) return;
        if (cfg.onDelete) { const blocked = cfg.onDelete(r); if (blocked === false) return; }
        await DB.transaction(() => {
          DB.remove(cfg.collection, id);
          cfg.onChange && cfg.onChange();
        }, { intent: cfg.intent || "crud" });
        UI.toast("Deleted.", "success"); draw();
      }
      async function onArchive(id) {
        const r = DB.getRecord(cfg.collection, id);
        const ok = await UI.confirm({ title: "Archive", message: "Archive " + (r && r.name) + "? It will be hidden from active lists but retained for history.", confirmText: "Archive" });
        if (!ok) return;
        await DB.transaction(() => {
          DB.update(cfg.collection, id, { status: "archived" });
          cfg.onChange && cfg.onChange();
        }, { intent: cfg.intent || "crud" });
        UI.toast("Archived.", "success"); draw();
      }

      // bind image handlers after modal opens — override formModal via wrapper
      draw();
    };
  }

  // wrap formModal to also bind image previews
  const _formModal = formModal;
  function formModalEx(title, fields, values) {
    return _formModal(title, fields, values).then((res) => res);
  }

  global.Kit = { formModal, entityPage, bindImage, fieldHtml, readForm, _formModal };
})(window);
