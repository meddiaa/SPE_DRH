import { publicError, errorCopy, safeRequestId } from "../shared/service-errors.js";
import { h } from "./components.js";

export function requestFeedback(state) {
  const failure = state.requestFailure;
  if (!failure) return "";
  const safe = publicError(failure.status, { code: failure.code, requestId: safeRequestId(failure.requestId) });
  const copy = errorCopy(safe.code, state.lang);
  return `<aside class="request-feedback" role="alert" aria-labelledby="request-feedback-title">
    <h2 id="request-feedback-title">${h(copy.title)}</h2><p>${h(copy.message)}</p>
    ${failure.uncertain ? `<p>${h(copy.uncertain)}</p>` : ""}
    ${safe.requestId ? `<p class="error-reference">${h(copy.reference)}: <bdi>${h(safe.requestId)}</bdi></p>` : ""}
    <button type="button" class="button button--danger" data-action="dismiss-request-failure">${h(copy.dismiss)}</button>
  </aside>`;
}

export function createRequestFeedback({ state, root }) {
  function sync() {
    const container = root.querySelector("#request-feedback");
    const dialogs = [...(root.querySelectorAll?.('[role="dialog"][aria-modal="true"]') || [])];
    const destination = dialogs.at(-1) || root.querySelector(".app-frame");
    // Keep alerts and their dismiss control inside the active modal's accessibility scope.
    if (container && destination && container.parentElement !== destination) destination.append?.(container);
    return container;
  }
  function update() {
    const container = sync();
    if (container) container.innerHTML = requestFeedback(state);
  }
  return {
    sync,
    report(failure) {
      if (failure.epoch !== state.authEpoch) return;
      state.requestFailure = failure;
      update();
    },
    dismiss() { state.requestFailure = null; update(); }
  };
}
