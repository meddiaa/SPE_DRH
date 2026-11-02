import { hasPermission } from "../../app/access.js";
import { apiDownload } from "../../api/request.js";

const sections = Object.freeze({ careerCivilStatus: "civil", careerInitialSituation: "initial", careerCurrentSituation: "current" });
const language = state => ["ar", "fr", "en"].includes(state.lang) ? state.lang : "fr";
const canUse = state => state.signedIn && state.role === "hr" && hasPermission(state, "employees.view") && hasPermission(state, "employees.export") &&
  !state.presentationMode && Object.hasOwn(sections, state.page);
const canExport = state => canUse(state) && state.careerSectionMode === "list";
const recordPhase = state => state.page === "careerCivilStatus" ? state.civilStatusPhase : state.careerAdministrativePhase;
const loadedSavedRecord = state => canUse(state) && state.careerSectionMode === "form" && state.careerRecordMode === "edit" &&
  /^\d+$/u.test(String(state.careerSelectedEmployeeId ?? "")) && Number(state.careerRecordVersion) > 0 &&
  Number(state.careerRecords?.[sections[state.page]]?.version) > 0 && ["edit", "review"].includes(recordPhase(state));
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

export function createCareerExportController({
  state, draw, fetch: request = apiDownload,
  urls = { createObjectURL: blob => URL.createObjectURL(blob), revokeObjectURL: url => URL.revokeObjectURL(url) },
  schedule = globalThis.setTimeout.bind(globalThis),
  waitForPrint = (printWindow, isCurrent) => new Promise(resolve => {
    const deadline = Date.now() + 10000;
    const poll = () => {
      if (!isCurrent() || printWindow.closed) return resolve(false);
      try {
        if (printWindow.location.href.startsWith("blob:") && printWindow.document.readyState === "complete") return resolve(true);
      } catch { return resolve(false); }
      if (Date.now() >= deadline) return resolve(false);
      schedule(poll, 50);
    };
    poll();
  }),
  anchors = { download: (url, filename) => {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  } },
  openPrintWindow = () => window.open("", "_blank")
}) {
  let version = 0;
  let pending = null;
  let activePrintWindow = null;
  const objectUrls = new Set();
  let abortController = null;

  function exportContext() {
    return { type: "export", authEpoch: state.authEpoch, userId: state.user?.id ?? null, page: state.page, lang: language(state),
      filters: [state.careerSearch, state.careerNameFilter, state.careerCodeFilter, state.careerStatusFilter] };
  }
  function printContext() {
    return { type: "print", authEpoch: state.authEpoch, userId: state.user?.id ?? null, page: state.page, lang: language(state),
      employeeId: String(state.careerSelectedEmployeeId), recordVersion: Number(state.careerRecordVersion),
      recordSectionVersion: Number(state.careerRecords?.[sections[state.page]]?.version) };
  }
  function stillAllowed(context) {
    return context.type === "export" ? canExport(state) && same(context, exportContext()) : loadedSavedRecord(state) && same(context, printContext());
  }
  function releasePrintWindow(target = activePrintWindow) {
    if (target && !target.closed) target.close();
    if (activePrintWindow === target) activePrintWindow = null;
  }
  function revokeUrls() {
    for (const url of objectUrls) urls.revokeObjectURL(url);
    objectUrls.clear();
  }
  function clearAction() {
    pending = null;
    state.careerExportAction = null;
  }
  function requestExport() {
    if (!canExport(state) || state.careerExportBusy || pending) return false;
    pending = exportContext();
    state.careerExportAction = "export";
    state.careerExportError = "";
    draw();
    return true;
  }
  function requestPrint() {
    if (!loadedSavedRecord(state) || state.careerExportBusy || pending) return false;
    pending = printContext();
    state.careerExportAction = "print";
    state.careerExportError = "";
    draw();
    return true;
  }
  function cancel() {
    if (!pending || state.careerExportBusy) return;
    clearAction();
    draw();
  }
  async function confirm() {
    if (!pending || state.careerExportBusy) return;
    const context = pending;
    if (!stillAllowed(context)) {
      clearAction();
      draw();
      return;
    }
    let printWindow = null;
    if (context.type === "print") {
      releasePrintWindow();
      printWindow = openPrintWindow();
      if (!printWindow) {
        clearAction();
        state.careerExportError = "careerExportUnavailable";
        draw();
        return;
      }
      printWindow.opener = null;
      activePrintWindow = printWindow;
    }
    const requestVersion = ++version;
    const current = () => requestVersion === version && state.authEpoch === context.authEpoch && stillAllowed(context);
    const ownsRequest = () => current() && pending === context;
    state.careerExportAction = null;
    state.careerExportBusy = true;
    state.careerExportError = "";
    abortController = new AbortController();
    const signal = abortController.signal;
    draw();
    let printBlobUrl = null;
    try {
      const isPrint = context.type === "print";
      const url = isPrint ? `/api/hr/employees/${encodeURIComponent(context.employeeId)}/career-records/print` : "/api/hr/career-records/export";
      const body = isPrint ? { lang: language(state) } : {
        section: sections[context.page], lang: language(state), q: state.careerSearch,
        name: state.careerNameFilter, internalCode: state.careerCodeFilter, status: state.careerStatusFilter
      };
      const response = await request(url, { method: "POST", credentials: "same-origin", signal,
        headers: { "Content-Type": "application/json", "x-csrf-token": state.csrfToken || "" }, body: JSON.stringify(body) });
      if (!ownsRequest()) {
        releasePrintWindow(printWindow);
        return;
      }
      if (!response.ok) {
        state.careerExportError = response.status === 404 ? "careerExportRecordMissing" :
          (response.status === 409 || response.status === 413) && !isPrint ? "careerExportTooLarge" : "careerExportUnavailable";
        releasePrintWindow(printWindow);
        return;
      }
      if (isPrint) {
        const html = await response.text();
        if (!ownsRequest()) {
          releasePrintWindow(printWindow);
          return;
        }
        printBlobUrl = urls.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
        objectUrls.add(printBlobUrl);
        printWindow.location.href = printBlobUrl;
        const ready = await waitForPrint(printWindow, current);
        if (!ready || !current()) {
          if (current()) state.careerExportError = "careerExportUnavailable";
          urls.revokeObjectURL(printBlobUrl);
          objectUrls.delete(printBlobUrl);
          releasePrintWindow(printWindow);
          return;
        }
        await printWindow.document.fonts?.ready;
        if (!current() || printWindow.closed) {
          urls.revokeObjectURL(printBlobUrl);
          objectUrls.delete(printBlobUrl);
          releasePrintWindow(printWindow);
          return;
        }
        let printDocumentCleared = false;
        const clearPrintedDocument = () => {
          if (printDocumentCleared) return;
          printDocumentCleared = true;
          urls.revokeObjectURL(printBlobUrl);
          objectUrls.delete(printBlobUrl);
          if (!printWindow.closed) printWindow.close();
          if (activePrintWindow === printWindow) activePrintWindow = null;
        };
        printWindow.addEventListener("afterprint", clearPrintedDocument, { once: true });
        printWindow.addEventListener("pagehide", clearPrintedDocument, { once: true });
        printWindow.focus();
        printWindow.print();
      } else {
        const blob = await response.blob();
        if (!ownsRequest()) return;
        const blobUrl = urls.createObjectURL(blob);
        objectUrls.add(blobUrl);
        anchors.download(blobUrl, "career-register.xlsx");
        schedule(() => {
          urls.revokeObjectURL(blobUrl);
          objectUrls.delete(blobUrl);
        }, 1000);
      }
    } catch {
      if (printBlobUrl) {
        urls.revokeObjectURL(printBlobUrl);
        objectUrls.delete(printBlobUrl);
      }
      if (ownsRequest()) state.careerExportError = "careerExportUnavailable";
      releasePrintWindow(printWindow);
    } finally {
      if (requestVersion === version) {
        pending = null;
        state.careerExportBusy = false;
        abortController = null;
        draw();
      }
    }
  }
  function reset() {
    version += 1;
    abortController?.abort();
    abortController = null;
    clearAction();
    releasePrintWindow();
    revokeUrls();
    state.careerExportBusy = false;
    state.careerExportError = "";
  }
  return { requestExport, requestPrint, confirm, cancel, reset };
}
