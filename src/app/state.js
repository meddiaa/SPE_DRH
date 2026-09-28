export const state = {
  lang: "fr", role: null, user: null, csrfToken: null, page: "login",
  signedIn: false, loading: true, authBusy: false, authError: "", authDetail: "", menuOpen: false,
  requests: [], selectedId: null, step: 1, formType: "",
  createdId: null, formError: false, confirmAction: null, rejectReason: "",
  filter: "all", search: "", toast: "",
  registrationDraft: {}, registrationError: "", registrationBusy: false,
  registrationRequests: [], registrationLoading: false, selectedRegistrationId: null,
  registrationConfirmAction: null, registrationVerificationError: false,
  registrationRejectReason: "", registrationRejectReasonError: false,
  selectedApprovalRoleId: "", registrationRoleError: false,
  accountRequestSearch: "", accountRequestStatus: "all",
  userSearch: "", userRole: "all",
  accessUsers: [], accessLoading: false, accessError: "",
  documentCatalog: [], catalogLoading: false, catalogBusy: false, catalogError: "",
  catalogDraft: { kind: "attestation", nameFr: "", nameEn: "", nameAr: "" },
  catalogFormOpen: false, catalogConfirmAction: null, catalogConfirmTypeId: null,
  catalogSearch: "", catalogKindFilter: "all", catalogStatusFilter: "active",
  leaveTypes: [], leaveLoading: false, leaveBusy: false, leaveError: "",
  leaveDraft: { nameFr: "", nameEn: "", nameAr: "", defaultDays: "" },
  leaveFormOpen: false, leaveConfirmAction: null, leaveConfirmTypeId: null,
  leaveSearch: "", leaveStatusFilter: "active",
  authEpoch: 0, registrationLoadVersion: 0
};

export const rolePages = {
  employee: new Set(["dashboard", "newRequest", "myRequests", "myDocuments", "profile", "help", "detail"]),
  hr: new Set(["dashboard", "requests", "employees", "documents", "leave", "careers", "payroll", "history", "help", "detail"]),
  admin: new Set(["dashboard", "accountRequests", "accountRequestDetail", "users", "documentCatalog", "leaveTypes", "history", "help"])
};
