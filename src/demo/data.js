export const people = {
  self: { name: "Samira Benali", number: "EMP-00128", direction: "Direction des Ressources Humaines", initials: "SB" },
  other: { name: "Yacine Amrani", number: "EMP-00094", direction: "Direction des Finances et des Moyens", initials: "YA" }
};

export const documentTypes = ["workCertificate", "salaryCertificate", "employmentCertificate"];

const seed = [
  { id: 1043, employee: "self", type: "workCertificate", status: "submitted", created: "2026-09-24T09:10:00", handler: null,
    history: [{ action: "createdAction", date: "2026-09-24T09:10:00", actor: "Samira Benali" }] },
  { id: 1042, employee: "self", type: "salaryCertificate", status: "issued", created: "2026-09-18T10:25:00", handler: "Nadia B.", issuedAt: "2026-09-20T14:20:00",
    history: [
      { action: "createdAction", date: "2026-09-18T10:25:00", actor: "Samira Benali" },
      { action: "takenAction", date: "2026-09-19T09:00:00", actor: "Nadia B." },
      { action: "approvedAction", date: "2026-09-20T11:00:00", actor: "Nadia B." },
      { action: "issuedAction", date: "2026-09-20T14:20:00", actor: "Nadia B." }
    ] },
  { id: 1041, employee: "other", type: "employmentCertificate", status: "in_progress", created: "2026-09-17T08:40:00", handler: "Nadia B.",
    history: [
      { action: "createdAction", date: "2026-09-17T08:40:00", actor: "Yacine Amrani" },
      { action: "takenAction", date: "2026-09-18T09:30:00", actor: "Nadia B." }
    ] }
];

export const demoRequests = () => structuredClone(seed);
export const requestRef = id => `DEM-${String(id).padStart(6, "0")}`;
export const allowedTransitions = {
  submitted: ["in_progress", "rejected"],
  in_progress: ["approved", "rejected"],
  approved: ["issued"],
  rejected: [],
  issued: [],
  cancelled: []
};
export const actionForStatus = {
  in_progress: "takenAction", approved: "approvedAction",
  rejected: "rejectedAction", issued: "issuedAction"
};
