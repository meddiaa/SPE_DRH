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
  accessRoles: [], permissionCatalog: [], accessUsers: [], accessLoading: false,
  accessBusy: false, accessError: "", roleDraftName: "", roleDraftPermissions: [], roleWorkspace: "employee",
  authEpoch: 0, registrationLoadVersion: 0
};

export const rolePages = {
  employee: new Set(["dashboard", "newRequest", "myRequests", "myDocuments", "profile", "help", "detail"]),
  hr: new Set(["dashboard", "requests", "employees", "documents", "leave", "careers", "payroll", "history", "help", "detail"]),
  admin: new Set(["dashboard", "access", "accountRequests", "accountRequestDetail", "history", "help"])
};
