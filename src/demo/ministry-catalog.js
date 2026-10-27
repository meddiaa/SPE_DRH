// Synthetic presentation catalog. Real requests use the database catalog.
import { leaveDurationPolicy } from "../shared/leave-rules.js";
const names = (fr, en, ar) => ({ fr, en, ar });
const purpose = [{ key: "purpose", labelKey: "paperPurpose", type: "text", required: false, maxLength: 500 }];
const eventDate = [{ key: "eventDate", labelKey: "paperEventDate", type: "date", required: false }];
const medicalDate = [{ key: "medicalCertificateDate", labelKey: "paperMedicalCertificateDate", type: "date", required: false }];

export const ministryDocumentCatalog = [
  { id: "formerWorkCertificate", kind: "certificat", templateKey: "work-certificate", names: names("Certificat de travail (ancien employé)", "Work certificate (former employee)", "شهادة عمل (موظف سابق)") },
  { id: "workVisaAttestation", kind: "attestation", templateKey: "visa-attestation", names: names("Attestation de travail pour visa", "Employment attestation for visa", "شهادة عمل لطلب التأشيرة") },
  { id: "employmentDeclaration", kind: "attestation", templateKey: "employment-declaration", names: names("Déclaration de travail", "Employment declaration", "إقرار بالعمل") },
  { id: "installationMinutes", kind: "autre", templateKey: "installation-minutes", names: names("Procès-verbal d’installation", "Appointment minutes", "محضر تنصيب") }
].map(type => ({ ...type, active: true, templateReviewRequired: false, requestFields: purpose }));

export const ministryLeaveCatalog = [
  { id: "ministryAnnual", templateKey: "annual-leave", names: names("Congé annuel ministère", "Annual leave", "عطلة سنوية"), requiresBalance: true, balanceGroup: "ministryAnnual" },
  { id: "ministryAnnualAbroad", templateKey: "annual-leave-abroad", names: names("Congé annuel hors du territoire national", "Annual leave outside the national territory", "عطلة سنوية صالحة خارج التراب الوطني"), requiresBalance: true, balanceGroup: "ministryAnnual" },
  { id: "ministryExceptional", templateKey: "exceptional-leave", names: names("Congé exceptionnel", "Exceptional leave", "عطلة استثنائية"), templateReviewRequired: true, requestFields: eventDate },
  { id: "ministryBirth", templateKey: "birth-leave", names: names("Congé exceptionnel - naissance", "Exceptional leave - birth", "عطلة استثنائية - ازدياد طفل"), defaultDays: 3, requestFields: eventDate },
  { id: "ministryCircumcision", templateKey: "circumcision-leave", names: names("Congé exceptionnel - circoncision", "Exceptional leave - circumcision", "عطلة استثنائية - ختان طفل"), defaultDays: 3, requestFields: eventDate },
  { id: "ministryMarriage", templateKey: "marriage-leave", names: names("Congé exceptionnel - mariage", "Exceptional leave - marriage", "عطلة استثنائية - زواج"), defaultDays: 3, requestFields: eventDate },
  { id: "ministryDeath", templateKey: "death-leave", names: names("Congé exceptionnel - décès", "Exceptional leave - death", "عطلة استثنائية - وفاة"), defaultDays: 3, requestFields: [...eventDate, { key: "relationship", labelKey: "paperRelationship", type: "text", required: false, maxLength: 200 }] },
  { id: "ministryMaternity", templateKey: "maternity-leave", names: names("Congé de maternité", "Maternity leave", "عطلة أمومـة"), templateReviewRequired: true, requestFields: medicalDate },
  { id: "ministrySick", templateKey: "sick-leave", names: names("Congé de maladie", "Sick leave", "عطلة مرضية"), requestFields: medicalDate }
].map(type => {
  const policy = leaveDurationPolicy(type);
  return { active: true, requiresBalance: false, defaultDays: null, balanceGroup: null,
    requestFields: [], templateReviewRequired: false, ...type,
    maxDays: policy.maxDays, fixedDays: policy.fixedDays,
    requestable: policy.configured && policy.templateKey !== "exceptional-leave",
    unavailableReason: policy.templateKey === "exceptional-leave" ? "LEAVE_TEMPLATE_UNAVAILABLE" : policy.configured ? null : "LEAVE_TYPE_UNCONFIGURED" };
});
