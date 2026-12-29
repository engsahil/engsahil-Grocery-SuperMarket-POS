/* ============================================================
   legal.js — Privacy Policy & Terms and Conditions pages
   Accessible both before and after login.
   ============================================================ */
(function (global) {
  "use strict";

  const UI = global.UI;

  function renderLegalShell(root, opts) {
    const isLoggedIn = !!(global.DB && global.DB.getSession());
    const backRoute = isLoggedIn ? "#/dashboard" : "#/login";
    const backLabel = isLoggedIn ? "Back to Dashboard" : "Back to Sign In";
    const otherRoute = opts.page === "privacy" ? "#/terms-and-conditions" : "#/privacy-policy";
    const otherLabel = opts.page === "privacy" ? "Terms & Conditions" : "Privacy Policy";

    root.innerHTML = `
      <div class="legal-page">
        <header class="legal-header">
          <div class="legal-header-inner">
            <a href="${backRoute}" class="legal-brand" aria-label="GroceryPOS Home">
              <img src="assets/logo-light.svg" alt="GroceryPOS" height="36" />
            </a>
            <div class="legal-nav">
              <a href="${otherRoute}" class="btn btn-ghost btn-sm">${otherLabel}</a>
              <a href="${backRoute}" class="btn btn-primary btn-sm">${UI.icon("arrowleft", 14)} ${backLabel}</a>
            </div>
          </div>
        </header>
        <main class="legal-main">
          <article class="legal-card">
            <div class="legal-meta">
              <span class="pill blue">Legal</span>
              <span class="muted small">Last updated: December 2026</span>
            </div>
            <h1>${opts.title}</h1>
            <p class="legal-lead">${opts.lead}</p>
            <div class="legal-body">${opts.body}</div>
            <div class="legal-footer-nav">
              <a href="${backRoute}" class="btn btn-ghost">${UI.icon("arrowleft", 14)} ${backLabel}</a>
              <a href="${otherRoute}" class="link-btn">${otherLabel}</a>
            </div>
          </article>
        </main>
        <footer class="legal-page-foot">
          GroceryPOS v1.1.0 &middot; <a href="#/privacy-policy">Privacy Policy</a> &middot; <a href="#/terms-and-conditions">Terms &amp; Conditions</a>
        </footer>
      </div>`;
  }

  function renderPrivacy(root) {
    renderLegalShell(root, {
      page: "privacy",
      title: "Privacy Policy",
      lead: "This Privacy Policy explains how GroceryPOS handles store, customer, employee, and transaction information.",
      body: `
        <section>
          <h2>1. How Data Is Stored</h2>
          <p>GroceryPOS is designed to run directly in your web browser. In this installation, business records—including products, categories, inventory levels, sales, purchases, supplier records, customer records, expenses, cash entries, and user settings—are stored locally in your browser's storage on the device where you use the software.</p>
          <p>GroceryPOS does not automatically transmit your store records to an external marketing server or third-party analytics service.</p>
        </section>

        <section>
          <h2>2. Information You Manage</h2>
          <p>Depending on how your store uses the software, you may enter:</p>
          <ul>
            <li>Business profile information (store name, address, phone, tax settings, and logo).</li>
            <li>Account credentials (owner and employee usernames and salted password hashes).</li>
            <li>Product catalog, pricing, stock quantities, and expiry dates.</li>
            <li>Customer and supplier names, contact details, and balance ledgers.</li>
            <li>Sales invoices, returns, purchases, cash drawer logs, and expenses.</li>
          </ul>
        </section>

        <section>
          <h2>3. Data Security &amp; Your Responsibility</h2>
          <p>Passwords are hashed inside the browser before being saved. However, because data in a local-only installation resides on the device you use, you are responsible for:</p>
          <ul>
            <li>Keeping your computer, browser, and operating system up to date and protected.</li>
            <li>Using strong passwords and signing out when leaving the device unattended.</li>
            <li>Limiting employee accounts to the minimum roles needed for their work.</li>
            <li>Regularly exporting backups from Settings so records are not lost if browser data is cleared or the device fails.</li>
          </ul>
        </section>

        <section>
          <h2>4. Clearing Browser Data &amp; Backups</h2>
          <p>Clearing your browser's site data or local storage will permanently remove records stored only in that browser unless you have saved a backup file. Exported backup files remain under your control on your chosen storage device.</p>
        </section>

        <section>
          <h2>5. Changes to This Policy</h2>
          <p>This policy may be updated when the software's architecture or data-handling practices change. Updated versions will be published directly within this application.</p>
        </section>

        <section>
          <h2>6. Support &amp; Contact</h2>
          <p>For questions about this software installation or privacy practices, please contact your store administrator or the software provider who supplied your GroceryPOS setup.</p>
        </section>
      `,
    });
  }

  function renderTerms(root) {
    renderLegalShell(root, {
      page: "terms",
      title: "Terms & Conditions",
      lead: "Please read these Terms and Conditions carefully before using GroceryPOS.",
      body: `
        <section>
          <h2>1. Acceptance of Terms</h2>
          <p>By accessing or using GroceryPOS, you agree to operate the software in accordance with these terms and all laws and regulations applicable to your retail business.</p>
        </section>

        <section>
          <h2>2. License &amp; Permitted Use</h2>
          <p>GroceryPOS is provided for managing legitimate grocery and supermarket retail operations, including point-of-sale billing, inventory tracking, purchasing, reporting, and store administration. You may not misuse the software to conduct unlawful activity or attempt to compromise its security.</p>
        </section>

        <section>
          <h2>3. User Accounts &amp; Roles</h2>
          <p>Store owners and administrators are responsible for creating, maintaining, and disabling employee accounts, assigning appropriate role permissions, and keeping login credentials confidential. Actions performed under an active account are recorded in the store's activity log.</p>
        </section>

        <section>
          <h2>4. Accuracy of Records &amp; Taxes</h2>
          <p>You are solely responsible for verifying product prices, tax rates, discounts, invoice totals, receipts, inventory counts, and financial reports generated by the software to ensure they meet your local accounting and tax requirements.</p>
        </section>

        <section>
          <h2>5. Backups &amp; Data Loss</h2>
          <p>Because this version of GroceryPOS stores business data in the browser where it runs, you are strongly encouraged to create regular backups using the export tools in Settings. The software cannot automatically recover records lost due to cleared browser storage, hardware failure, or accidental deletion.</p>
        </section>

        <section>
          <h2>6. Limitations of Liability</h2>
          <p>GroceryPOS is provided "as is" without warranties of any kind regarding uninterrupted operation, fitness for a particular purpose, or freedom from defects. To the maximum extent permitted by law, the software authors and distributors are not liable for any indirect, incidental, or consequential damages, including lost profits or data loss arising from use of the application.</p>
        </section>

        <section>
          <h2>7. Updates &amp; Modifications</h2>
          <p>Features, documentation, and these terms may be updated in future releases of GroceryPOS. Continued use of the software after updates are published constitutes acceptance of the revised terms.</p>
        </section>

        <section>
          <h2>8. Support</h2>
          <p>Technical assistance, installation guidance, and configuration questions should be directed to your system administrator or the support contact provided with your deployment.</p>
        </section>
      `,
    });
  }

  global.LegalPages = {
    renderPrivacy,
    renderTerms,
    isLegalRoute(route) {
      return route === "privacy-policy" || route === "terms-and-conditions";
    },
    renderRoute(root, route) {
      if (route === "privacy-policy") { renderPrivacy(root); return true; }
      if (route === "terms-and-conditions") { renderTerms(root); return true; }
      return false;
    },
  };
})(window);
