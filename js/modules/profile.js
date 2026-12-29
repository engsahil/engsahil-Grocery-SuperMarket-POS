/* ============================================================
   profile.js — Account details, permissions & password changes
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI;

  const LABELS = {
    "dashboard.view": "Dashboard", "pos.use": "Point of Sale", "products.view": "View products", "products.manage": "Manage products",
    "categories.manage": "Manage categories", "inventory.manage": "Manage inventory", "purchases.manage": "Manage purchases",
    "suppliers.manage": "Manage suppliers", "customers.manage": "Manage customers", "sales.view": "View sales", "sales.refund": "Refund sales",
    "returns.manage": "Process returns", "expenses.manage": "Manage expenses", "cash.manage": "Manage cash", "employees.manage": "Manage employees",
    "reports.view": "View reports", "settings.view": "View settings", "settings.manage": "Manage settings", "data.export": "Export data", "data.import": "Import data",
  };

  function render(root) {
    const user = global.Auth.currentUser();
    if (!user) { root.innerHTML = UI.emptyState("Not signed in", "Sign in to view your profile.", "user"); return; }
    const ctx = DB.currentContext();
    const employee = user.isOwner ? null : DB.getRecord("employees", user.id);
    const activities = DB.listColl("activities").filter((a) => a.by === user.name).slice(0, 10);
    const caps = user.caps === "*" ? Object.keys(LABELS) : (user.caps || []);
    root.innerHTML = `
      <div class="page-head"><h1>My Profile</h1></div>
      <div class="panel mb-3"><div class="panel-body flex center gap-2 wrap">
        <div class="avatar">${Core.escapeHtml((user.name || "U").charAt(0).toUpperCase())}</div>
        <div><h2>${Core.escapeHtml(user.name)}</h2><div class="muted">${Core.escapeHtml(user.username)} · ${Core.escapeHtml(user.roleLabel || user.role)}</div><div class="mt-1"><span class="pill blue">${user.isOwner ? "Store owner" : "Staff account"}</span></div></div>
        <div class="spacer" style="flex:1"></div><button class="btn btn-ghost" id="profileLogout">${UI.icon("logout",15)} Sign Out</button>
      </div></div>
      <div class="grid cols-2">
        <div class="panel"><div class="panel-head"><h3>Account Details</h3></div><div class="panel-body">
          <div class="field"><label>Full name</label><input class="input" id="profileName" value="${Core.escapeHtml(user.name || "")}"></div>
          ${employee ? `<div class="field"><label>Phone</label><input class="input" id="profilePhone" value="${Core.escapeHtml(employee.phone || "")}"></div>` : `<div class="field"><label>Store email</label><input class="input" value="${Core.escapeHtml(ctx.client.email || "")}" disabled></div>`}
          <div class="field"><label>Username / login</label><input class="input" value="${Core.escapeHtml(user.username)}" disabled></div>
          <button class="btn btn-primary" id="saveProfile">${UI.icon("save",15)} Save Profile</button>
        </div></div>
        <div class="panel"><div class="panel-head"><h3>Change Password</h3></div><div class="panel-body">
          <div class="field"><label>Current password</label><input class="input" type="password" id="currentPassword" autocomplete="current-password"></div>
          <div class="field"><label>New password</label><input class="input" type="password" id="newPassword" autocomplete="new-password"></div>
          <div class="field"><label>Confirm new password</label><input class="input" type="password" id="confirmPassword" autocomplete="new-password"></div>
          <button class="btn btn-primary" id="changePassword">${UI.icon("lock",15)} Update Password</button>
        </div></div>
      </div>
      <div class="grid cols-2 mt-3">
        <div class="panel"><div class="panel-head"><h3>Your Permissions</h3></div><div class="panel-body"><div class="perm-grid">${caps.map((cap) => `<span class="pill slate">${Core.escapeHtml(LABELS[cap] || cap)}</span>`).join("") || '<span class="muted">No additional permissions assigned.</span>'}</div></div></div>
        <div class="panel"><div class="panel-head"><h3>Recent Account Activity</h3></div><div class="panel-body">${activities.length ? activities.map((a) => `<div class="flex between center mb-1"><span>${Core.escapeHtml(a.message)}</span><span class="muted small">${Core.timeAgo(a.at)}</span></div>`).join("") : '<div class="muted">No account activity yet.</div>'}</div></div>
      </div>`;

    root.querySelector("#profileLogout").onclick = () => global.Auth.logout();
    root.querySelector("#saveProfile").onclick = () => {
      const name = root.querySelector("#profileName").value.trim();
      if (!name) { UI.toast("Name is required.", "warning"); return; }
      if (user.isOwner) {
        DB.updateClient(user.clientId, { ownerName: name });
      } else {
        DB.update("employees", user.id, { name, phone: root.querySelector("#profilePhone") ? root.querySelector("#profilePhone").value.trim() : employee.phone });
      }
      user.name = name;
      const current = DB.currentContext(); if (current && current.user) current.user.name = name;
      DB.persist(); UI.toast("Profile saved.", "success"); render(root);
    };
    root.querySelector("#changePassword").onclick = async () => {
      const current = root.querySelector("#currentPassword").value;
      const next = root.querySelector("#newPassword").value;
      const confirm = root.querySelector("#confirmPassword").value;
      if (next.length < 6) { UI.toast("New password must be at least 6 characters.", "warning"); return; }
      if (next !== confirm) { UI.toast("New passwords do not match.", "warning"); return; }
      const verified = await global.Auth.authenticate(user.username, current);
      if (!verified || verified.id !== user.id || verified.clientId !== user.clientId) { UI.toast("Current password is incorrect.", "error"); return; }
      await global.Auth.setPassword(next);
      root.querySelector("#currentPassword").value = ""; root.querySelector("#newPassword").value = ""; root.querySelector("#confirmPassword").value = "";
      UI.toast("Password updated.", "success");
    };
  }

  global.App.register({ id: "profile", title: "My Profile", icon: "user", roles: [], render });
})(window);
