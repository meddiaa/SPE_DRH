export const state = {
  lang: "fr", role: null, user: null, csrfToken: null, page: "login",
  signedIn: false, loading: true, authBusy: false, authError: "", menuOpen: false,
  requests: [], selectedId: null, step: 1, formType: "",
  createdId: null, formError: false, confirmAction: null, rejectReason: "",
  filter: "all", search: "", toast: "",
  registrationDraft: {}, registrationError: "", registrationBusy: false,
  registrationRequests: [], registrationLoading: false, selectedRegistrationId: null,
  registrationConfirmAction: null, registrationVerificationError: false,
  selectedApprovalRoleId: "", registrationRoleError: false,
  accountRequestSearch: "", accountRequestStatus: "all",
  userSearch: "", userRole: "all",
  accessUsers: [], accessLoading: false, accessError: "",
  documentCatalog: [], catalogLoading: false, catalogBusy: false, catalogError: "",
  catalogDraft: { kind: "attestation", nameFr: "", nameEn: "", nameAr: "" },
  authEpoch: 0, registrationLoadVersion: 0
};

export const rolePages = {
  employee: new Set(["dashboard", "newRequest", "myRequests", "myDocuments", "profile", "help", "detail"]),
  hr: new Set(["dashboard", "requests", "employees", "documents", "leave", "careers", "payroll", "history", "help", "detail"]),
  admin: new Set(["dashboard", "accountRequests", "accountRequestDetail", "users", "documentCatalog", "history", "help"])
};
