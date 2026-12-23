(function () {
  if (window.RBLXToolsToolReport) return;
  var assetTools = ["Clothing", "UGC", "UGC Downloader", "Media", "Media Downloader", "Audio", "Audio Downloader", "Animations"];
  function attachmentData(file) {
    if (!file) return Promise.resolve(null);
    if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error("Attachments must be 5 MB or smaller."));
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve({ name: file.name, type: file.type, dataUrl: reader.result }); };
      reader.onerror = function () { reject(new Error("Could not read the attachment.")); };
      reader.readAsDataURL(file);
    });
  }
  function open(tool, page) {
    if (document.querySelector(".tool-report-overlay")) return;
    var hasAssetUrl = assetTools.includes(tool);
    var overlay = document.createElement("div");
    overlay.className = "tool-report-overlay";
    overlay.dataset.rblxShellOverlay = "true";
    overlay.innerHTML = '<form class="tool-report-modal" role="dialog" aria-modal="true" aria-labelledby="toolReportTitle"><h2 id="toolReportTitle"></h2><p>Tell our support team what went wrong. Account details are sent privately to staff and are never included in the public report.</p><label>Reason<select id="toolReportReason"><option value="feature">Tool issue</option>' + (hasAssetUrl ? '<option value="download">Downloadable content</option>' : '') + '<option value="performance">Slow loading or performance</option><option value="display">Display or layout issue</option><option value="other">Other</option></select></label>' + (hasAssetUrl ? '<label id="toolReportUrl" hidden>Roblox item URL or asset ID<input id="toolReportItemUrl" type="text" maxlength="500" placeholder="Roblox URL or asset ID"></label>' : '') + '<label>What happened?<textarea id="toolReportDetails" required maxlength="1800" placeholder="Tell us what happened and what you expected."></textarea></label><label>Attachment (optional, up to 5 MB)<input id="toolReportAttachment" type="file" accept="image/png,image/jpeg,image/gif,image/webp,.txt"></label><label id="toolReportContact">Contact email (optional for guests)<input id="toolReportContactEmail" type="email" maxlength="160" placeholder="you@example.com"></label><p id="toolReportStatus" role="status" aria-live="polite"></p><div class="tool-report-actions"><button type="button" class="tool-report-cancel">Cancel</button><button class="tool-report-submit">Send report</button></div></form>';
    overlay.querySelector("h2").textContent = "Report " + tool;
    try { if (JSON.parse(localStorage.getItem("rblxtools_auth_user") || "null")?.id) overlay.querySelector("#toolReportContact").hidden = true; } catch (_error) {}
    document.body.appendChild(overlay);
    var form = overlay.querySelector("form"), reason = form.querySelector("#toolReportReason"), itemField = form.querySelector("#toolReportUrl"), itemInput = form.querySelector("#toolReportItemUrl"), status = form.querySelector("#toolReportStatus");
    function close() { document.removeEventListener("keydown", keyHandler); overlay.remove(); }
    function keyHandler(event) { if (event.key === "Escape" && !form.querySelector(".tool-report-submit").disabled) close(); }
    document.addEventListener("keydown", keyHandler);
    reason.addEventListener("change", function () { if (itemField) { itemField.hidden = reason.value !== "download"; itemInput.required = !itemField.hidden; } });
    overlay.querySelector(".tool-report-cancel").onclick = close;
    overlay.addEventListener("click", function (event) { if (event.target === overlay && !form.querySelector(".tool-report-submit").disabled) close(); });
    form.onsubmit = async function (event) {
      event.preventDefault();
      var submit = form.querySelector(".tool-report-submit");
      if (submit.disabled) return;
      submit.disabled = true;
      status.textContent = "Sending your report…";
      try {
        var file = form.querySelector("#toolReportAttachment").files[0];
        var body = { tool: tool, title: tool + " report", body: form.querySelector("#toolReportDetails").value.trim(), reason: reason.options[reason.selectedIndex].text, itemUrl: itemInput && !itemField.hidden ? itemInput.value.trim() : "", pageUrl: page || location.pathname, contactEmail: form.querySelector("#toolReportContactEmail").value.trim(), attachment: await attachmentData(file) };
        var response = await fetch("/api/community-posts/bug-reports", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        var result = await response.json().catch(function () { return {}; });
        if (!response.ok) throw new Error(result.error || "Could not submit your report. Please try again.");
        if (window.RBLXToolsToast) {
          close();
          window.RBLXToolsToast.show("Report submitted and added to Community Bug Reports.", "success");
          return;
        }
        form.innerHTML = '<h2>Report received</h2><p>Your report was sent to the support team and added to Community Bug Reports.</p><div class="tool-report-actions"><button type="button" class="tool-report-submit">Done</button></div>';
        form.querySelector("button").onclick = close;
      } catch (error) {
        var message = error.message || "Could not send your report.";
        if (!window.RBLXToolsToast?.showResult?.(status, message, "error")) status.textContent = message;
        submit.disabled = false;
      }
    };
    reason.focus();
  }
  window.RBLXToolsToolReport = { open: open };
  document.addEventListener("click", function (event) {
    var trigger = event.target.closest?.("[data-tool-report-target]");
    if (!trigger) return;
    event.preventDefault();
    open(trigger.dataset.toolReportTarget, trigger.dataset.toolReportPage);
  });
  var actionRow = document.getElementById("rblxToolActions");
  var tool = document.body.dataset.toolReport || actionRow?.dataset.toolName;
  if (tool && !document.querySelector(".tool-report-trigger")) {
    var trigger = document.createElement("button");
    trigger.className = "tool-report-trigger";
    trigger.type = "button";
    trigger.textContent = "Report issue";
    trigger.dataset.toolReportTarget = tool;
    if (actionRow) actionRow.appendChild(trigger);
    else {
      var target = document.querySelector("#ugcButton,#templateButton,#downloadButton,#fetchButton,#audioButton,#processBtn,#generateButton,#animationButton,.rblx-cleaner-actions");
      if (target) target.insertAdjacentElement("afterend", trigger);
    }
  }
}());
