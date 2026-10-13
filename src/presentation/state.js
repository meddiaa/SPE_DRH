import { state as initialState } from "../app/state.js";
import { defaultLanguage, languages } from "../shared/i18n.js";
import { demoRequests, people } from "../demo/data.js";
import { ministryDocumentCatalog, ministryLeaveCatalog } from "../demo/ministry-catalog.js";
import { paperIssueFields } from "../shared/ministry-papers.js";

const users = {
  employee: { id: "presentation-employee", username: "employee@example.com", displayName: "Samira Benali", employeeNumber: "EMP-00128", role: "employee", permissions: ["requests.create", "requests.view_own", "documents.view_own"] },
  hr: { id: "presentation-hr", username: "rh@example.com", displayName: "Agent RH", employeeNumber: "EMP-00002", role: "hr", permissions: ["requests.view", "requests.process", "documents.issue", "employees.view", "employees.manage", "payroll.view", "history.view"] },
  admin: { id: "presentation-admin", username: "admin", displayName: "Administrateur", employeeNumber: "EMP-00001", role: "admin", permissions: ["accounts.review", "users.view", "audit.view", "catalog.manage", "leave_types.manage", "career_references.manage"] }
};

const catalog = [
  { id: "workCertificate", kind: "attestation", active: true, names: { fr: "Attestation de travail", en: "Employment attestation", ar: "شهادة عمل" } },
  { id: "salaryCertificate", kind: "attestation", active: true, names: { fr: "Attestation de salaire", en: "Salary attestation", ar: "شهادة راتب" } },
  { id: "employmentCertificate", kind: "certificat", active: true, names: { fr: "Certificat d'emploi", en: "Employment certificate", ar: "شهادة توظيف" } }
];

const leaveTypes = [
  { id: "annual", active: true, defaultDays: 30, requiresBalance: true, names: { fr: "Congé annuel", en: "Annual leave", ar: "عطلة سنوية" } },
  { id: "exceptional", active: true, defaultDays: 3, requiresBalance: false, names: { fr: "Congé exceptionnel", en: "Exceptional leave", ar: "عطلة استثنائية" } }
];

const leaveRequests = [
  { id: "presentation-leave-1", reference: "CONGE-DEMO-001", employeeName: "Samira Benali", employeeNumber: "EMP-00128",
    typeId: "annual", typeNames: leaveTypes[0].names, status: "submitted", startDate: "2026-10-20", endDate: "2026-10-24",
    days: 5, submittedAt: "2026-10-03T09:00:00Z", requiresBalance: true, charges: [], history: [] }
];

export const presentationRoles = Object.freeze(["employee", "hr", "admin"]);

export function presentationState(role = "employee", lang = defaultLanguage) {
  if (!presentationRoles.includes(role)) throw new Error("Unknown presentation role");
  const state = structuredClone(initialState);
  state.presentationMode = true;
  state.signedIn = true;
  state.loading = false;
  state.role = role;
  state.user = structuredClone(users[role]);
  state.lang = languages.includes(lang) ? lang : defaultLanguage;
  state.page = "dashboard";
  state.requests = demoRequests().map(request => ({ ...request, person: people[request.employee] }));
  state.documentCatalog = structuredClone([...catalog.map(type => ({ ...type, active: false })), ...ministryDocumentCatalog]);
  state.leaveTypes = structuredClone(ministryLeaveCatalog);
  state.employeeLeaveCatalog = structuredClone(ministryLeaveCatalog);
  state.employeeLeaveRequests = structuredClone(leaveRequests.map(request => ({ ...request,
    typeId: ministryLeaveCatalog[0].id, typeNames: ministryLeaveCatalog[0].names,
    templateKey: ministryLeaveCatalog[0].templateKey, balanceGroup: ministryLeaveCatalog[0].balanceGroup,
    requestFields: [], issueFields: paperIssueFields(ministryLeaveCatalog[0].templateKey), details: {}, paperData: {} })));
  state.accessUsers = Object.values(users).map(user => ({ ...structuredClone(user), roleId: user.role }));
  state.registrationRequests = [
    { requestId: "PRESENTATION-001", firstName: "Nadia", lastName: "Test", employeeNumber: "EMP-00888",
      email: "nadia.test@example.com", status: "pending", submittedAt: "2026-10-04T08:30:00Z" }
  ];
  return state;
}
