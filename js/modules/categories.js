/* ============================================================
   categories.js — Product categories & subcategories
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  function render(root) {
    Kit.entityPage({
      title: "Categories", collection: "categories",
      canView: "products.view", canManage: "products.manage",
      searchFields: ["name"],
      addLabel: "Add Category", addTitle: "Add Category", emptyTitle: "No categories yet",
      emptyText: "Organize products by creating categories.",
      searchPlaceholder: "Search categories…",
      formFields: [
        { name: "name", label: "Category Name", required: true, placeholder: "e.g. Beverages" },
        { name: "parentId", label: "Parent Category", type: "select", options: parentOptions, placeholder: "None (top level)" },
        { name: "description", label: "Description", type: "textarea" },
      ],
      columns: [
        { label: "Name", render: (r) => `<div class="bold">${Core.escapeHtml(r.name)}</div>${r.parentName ? `<div class="muted small">↳ ${Core.escapeHtml(r.parentName)}</div>` : ""}` },
        { label: "Products", render: (r) => productCount(r.id) },
        { label: "Description", render: (r) => `<span class="muted">${Core.escapeHtml(r.description || "—")}</span>` },
      ],
      makeRecord: (v, existing) => {
        const parent = v.parentId ? DB.getRecord("categories", v.parentId) : null;
        return { name: v.name, parentId: v.parentId || null, parentName: parent ? parent.name : null, description: v.description, createdAt: existing ? existing.createdAt : new Date().toISOString() };
      },
      onDelete: (r) => {
        const count = DB.listColl("products").filter((p) => p.categoryId === r.id).length;
        if (count) { UI.toast("Move or delete the " + count + " product(s) in this category first.", "warning"); return false; }
      },
    })(root);
  }

  function parentOptions() {
    return DB.listColl("categories").map((c) => ({ value: c.id, label: c.name }));
  }
  function productCount(catId) {
    const n = DB.listColl("products").filter((p) => p.categoryId === catId).length;
    return `<span class="pill gray">${n} items</span>`;
  }

  global.App.register({ id: "categories", title: "Categories", icon: "categories", roles: ["products.view"], render });
})(window);
