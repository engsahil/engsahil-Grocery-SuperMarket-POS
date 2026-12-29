/* ============================================================
   employees.js — Staff profiles, roles, permissions, activity
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  const CAP_LABELS = {
    "dashboard.view":"View Dashboard","pos.use":"Use POS","products.view":"View Products","products.manage":"Manage Products",
    "categories.manage":"Manage Categories","inventory.manage":"Manage Inventory","purchases.manage":"Manage Purchases",
    "suppliers.manage":"Manage Suppliers","customers.manage":"Manage Customers","sales.view":"View Sales",
    "sales.refund":"Refund Sales","returns.manage":"Process Returns","expenses.manage":"Manage Expenses","cash.manage":"Manage Cash",
    "employees.manage":"Manage Employees","reports.view":"View Reports","settings.view":"View Settings","settings.manage":"Manage Settings",
    "data.export":"Export Data","data.import":"Import Data",
  };
  const CAP_GROUPS = [
    ["dashboard.view","pos.use"],["products.view","products.manage","categories.manage"],["inventory.manage","purchases.manage","suppliers.manage"],
    ["customers.manage","sales.view","sales.refund","returns.manage"],["expenses.manage","cash.manage"],
    ["employees.manage","reports.view","settings.view","settings.manage","data.export","data.import"],
  ];

  function render(root) {
    if (!global.Auth.can("employees.manage")) { root.innerHTML = UI.emptyState("Access restricted", "You cannot manage employees.", "shield"); return; }
    const isOwner = global.Auth.currentUser().isOwner;
    let search = "";
    function draw() {
      let list = DB.listColl("employees");
      if (search) { const q=search.toLowerCase(); list = list.filter((e)=>(e.name||"").toLowerCase().includes(q)||(e.username||"").toLowerCase().includes(q)); }
      root.innerHTML = `
        <div class="page-head"><h1>Employees &amp; Roles</h1><div class="spacer"></div>
          <button class="btn btn-primary" id="addBtn">${UI.icon("plus",15)} Add Employee</button>
        </div>
        <div class="toolbar"><input class="filter-input" id="searchInput" placeholder="Search employees…"><div class="spacer"></div><span class="muted small">${list.length} staff</span></div>
        ${list.length?UI.table(
          [{t:"Name"},{t:"Username"},{t:"Role"},{t:"Last Activity",cls:"t-right"},{t:"",cls:"t-right"}],
          list.map((e)=>`<tr><td><div class="flex gap-1 center"><div class="av" style="width:32px;height:32px;font-size:13px">${Core.escapeHtml((e.name||"U").charAt(0).toUpperCase())}</div><div><div class="bold">${Core.escapeHtml(e.name)}</div><div class="muted small">${Core.escapeHtml(e.phone||"")}</div></div></div></td>
          <td class="mono">${Core.escapeHtml(e.username||"")}</td>
          <td><span class="pill ${e.role==="admin"?"blue":"slate"}">${(global.ROLE_LABEL[e.role]||e.role)}</span></td>
          <td class="t-right muted small">${e.lastActive?Core.timeAgo(e.lastActive):"—"}</td>
          <td class="t-right"><div class="actions">
            <button class="act" data-edit="${e.id}" title="Edit">${UI.icon("edit",15)}</button>
            ${isOwner&&e.username!==global.Auth.currentUser().username?`<button class="act danger" data-del="${e.id}" title="Remove">${UI.icon("trash",15)}</button>`:""}
          </div></td></tr>`).join("")
        ):UI.emptyState("No employees", "Add staff and assign roles or custom permissions.", "employees")}`;

      root.querySelector("#addBtn").onclick = () => openForm(null);
      root.querySelector("#searchInput").oninput = (e)=>{search=e.target.value;draw();};
      root.querySelectorAll("[data-edit]").forEach((b)=>b.onclick=()=>openForm(b.dataset.edit));
      root.querySelectorAll("[data-del]").forEach((b)=>b.onclick=onDelete);
    }

    async function openForm(id) {
      const e = id ? DB.getRecord("employees", id) : null;
      const v = e || {};
      const m = UI.modal({ title: e?"Edit Employee":"Add Employee", wide: true,
        body: `<div class="form-grid">
            <div class="field"><label>Full Name <span class="req">*</span></label><input class="input" id="e_name" value="${Core.escapeHtml(v.name||"")}"></div>
            <div class="field"><label>Phone</label><input class="input" id="e_phone" value="${Core.escapeHtml(v.phone||"")}"></div>
            <div class="field"><label>Username / Login <span class="req">*</span></label><input class="input" id="e_user" value="${Core.escapeHtml(v.username||"")}" placeholder="staff.login"></div>
            <div class="field"><label>Password ${e?"(leave blank to keep)":"<span class='req'>*</span>"}</label><input class="input" type="password" id="e_pw" placeholder="min 6 chars"></div>
            <div class="field"><label>Role</label><select class="select" id="e_role">
              <option value="manager" ${e&&e.role==="manager"?"selected":""}>Manager</option>
              <option value="cashier" ${e&&e.role==="cashier"?"selected":""}>Cashier</option>
              <option value="inventory" ${e&&e.role==="inventory"?"selected":""}>Inventory Manager</option>
              <option value="custom" ${e&&e.role==="custom"?"selected":""}>Custom Role</option>
            </select></div>
            <div class="field"><label>Status</label><select class="select" id="e_status">
              <option value="active" ${!e||e.status==="active"?"selected":""}>Active</option>
              <option value="disabled" ${e&&e.status==="disabled"?"selected":""}>Disabled</option></select></div>
          </div>
          <div class="divider"></div>
          <div class="flex between center mb-1"><b>Permissions</b><span class="muted small">Auto-managed by role; use Custom Role to fine-tune.</span></div>
          <div id="permBox" class="perm-grid"></div>` });
      const custom = e && e.role === "custom";
      const sel = (m.body.querySelector("#e_role"));
      function renderPerms() {
        const role = sel.value;
        const granted = role === "custom" ? (e && e.permissions ? e.permissions : []) : (global.ROLE_CAPS[role] || []);
        m.body.querySelector("#permBox").innerHTML = (role === "custom" ? CAP_GROUPS.flat() : CAP_GROUPS.flat()).map((cap)=>`
          <label class="checkbox-row"><span class="switch"><input type="checkbox" data-cap="${cap}" ${granted.includes(cap)?"checked":""} ${role!=="custom"?"disabled":""}><span class="track"></span></span> ${CAP_LABELS[cap]||cap}</label>`).join("");
      }
      renderPerms();
      sel.onchange = renderPerms;

      m.overlay.querySelector(".modal-foot").innerHTML = `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="eSave">${UI.icon("save",15)} Save</button>`;
      m.overlay.querySelector("#eSave").onclick = () => save(e, m, renderPerms);
    }
    async function save(e, m, renderPerms) {
      const name = m.body.querySelector("#e_name").value.trim();
      const username = m.body.querySelector("#e_user").value.trim();
      const pw = m.body.querySelector("#e_pw").value;
      const role = m.body.querySelector("#e_role").value;
      const status = m.body.querySelector("#e_status").value;
      if (!name || !username) { UI.toast("Name and username are required.", "warning"); return; }
      // uniqueness
      const dup = DB.listColl("employees").find((x)=>x.username.toLowerCase()===username.toLowerCase() && x.id!==(e&&e.id));
      if (dup) { UI.toast("Username already exists.", "warning"); return; }
      if (DB.findClientByEmail(username)) { UI.toast("That username is already used by a store owner account.", "warning"); return; }
      let permissions = role === "custom" ? Array.from(m.body.querySelectorAll("[data-cap]:checked")).map((c)=>c.dataset.cap) : undefined;
      if (e) {
        const patch = { name, username, phone: m.body.querySelector("#e_phone").value.trim(), role, status, permissions: role==="custom"?permissions:e.permissions };
        if (pw) { e.salt = await DB.makeSalt(); e.passwordHash = await DB.hashPassword(pw, e.salt); patch.salt=e.salt; patch.passwordHash=e.passwordHash; }
        DB.update("employees", e.id, patch);
        UI.toast("Employee updated.", "success");
      } else {
        if (!pw || pw.length < 6) { UI.toast("Password must be at least 6 characters.", "warning"); return; }
        const salt = await DB.makeSalt();
        const passwordHash = await DB.hashPassword(pw, salt);
        DB.insert("employees", { id: DB.uid("emp"), name, username, phone: m.body.querySelector("#e_phone").value.trim(), role, status, permissions: role==="custom"?permissions:[], salt, passwordHash, createdAt: new Date().toISOString(), lastActive: new Date().toISOString() });
        UI.toast("Employee added.", "success");
      }
      m.close(); draw();
    }
    async function onDelete(ev) {
      const id = ev.target.closest("[data-del]").dataset.del;
      const e = DB.getRecord("employees", id);
      if (global.Auth.currentUser() && global.Auth.currentUser().id === id) { UI.toast("You cannot remove the account you are currently using.", "warning"); return; }
      const ok = await UI.confirm({ title:"Remove Employee", message:"Remove "+e.name+"? They will no longer be able to sign in.", danger:true, confirmText:"Remove" });
      if (!ok) return;
      DB.remove("employees", id);
      UI.toast("Employee removed.", "success"); draw();
    }
    draw();
  }

  global.App.register({ id: "employees", title: "Employees", icon: "employees", roles: ["employees.manage"], render });
})(window);
