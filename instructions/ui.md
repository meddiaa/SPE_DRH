# UI brief — Human Resources portal

## 1. Purpose and scope

Build a simple, trustworthy web portal for three audiences:

1. **Employees** sign in, request a paper, follow its progress, and download an issued document.
2. **RH staff** review requests, work on employee records, issue documents, and consult the history allowed by their role.
3. **Administrators** review account requests, manage users and maintain the document and leave catalogs.

The interface should feel related to the ministry websites shown in the supplied screenshots, while serving a private, task-focused application. Use the ministry's **approved current name, emblem, and logo files**; the screenshots show different service and ministry branding, so do not copy a name or logo from either screenshot into the product by default.

The current data model is in `../../BDD.sql`. This brief defines the UI; it does not imply that all screens already have application logic behind them.

## 2. Visual references and design direction

| Reference | Visible traits to carry forward |
| --- | --- |
| [Public ministry page](https://www.oilmines.gov.dz/) | White institutional navigation, dark text, restrained white content panels on a pale gray background, multilingual identity, and footer groups for RH information and contact. The public site's red accents are a reference only; use the portal's institutional blue for those accents. |
| [MarkabatiDZ service form](https://markabatidz.energy.gov.dz/) | White identity header with official emblems, pale gray page background, centered white form card, short step indicator, clear labels and generous field spacing. Blue identifies the current step and forward action in the supplied screenshot. |

The browser tabs, address bar, taskbar, news photography, and advertising-like content are **not** part of the portal's design. The screenshots do not show a footer, so the footer below is a proposed portal component. Color values are approximate visual matches, not official brand specifications; replace them with approved brand tokens if the ministry supplies them.

**Design principle:** put the user's next task in the first screenful. Keep pages calm, with one clear primary action. Prefer short French labels, ordinary words, and visible status text over decorative effects.

## 3. Color, type, and spacing

| Token | Suggested value | Use |
| --- | --- | --- |
| Institutional blue | `#185A82` | Active navigation, hover accents, card borders and markers, dialog decoration, footer rule, and other noncritical accents. |
| Institutional blue hover | `#124768` | Hover or pressed state for institutional blue; use a pale blue such as `#EAF3F8` behind dark text. |
| Action blue | `#0B70D9` | Primary form buttons, links, active request step, keyboard focus. Keep it visually distinct from institutional blue. |
| Success green | `#258A45` | Confirmed success or issued status only. |
| Page background | `#F2F4F6` | Main application canvas. |
| Surface | `#FFFFFF` | Header, cards, forms, tables, footer. |
| Main text | `#1F2933` | Headings and body text. |
| Secondary text | `#52606D` | Help text, dates, secondary metadata. |
| Border | `#D5DCE2` | Inputs, cards, table dividers. |
| Critical red | `#B42318` | Destructive actions, critical errors, and explicit rejection feedback only; always pair it with text. Never use red for decoration. |

- Use a clean sans-serif interface font with good French and Arabic coverage. A practical pair is **Arial or Noto Sans** for French and **Noto Sans Arabic** for Arabic; use local/approved font assets if available.
- Body text: about **16 px** with comfortable line spacing. Page titles: **28–32 px** on desktop, **24–28 px** on mobile. Section titles: **20–24 px**. Form labels: at least **14 px**, medium weight.
- Use a small spacing scale consistently: **8, 16, 24, 32 px**. Keep card corners subtle (about **6–8 px**) and shadows faint. Avoid glossy buttons, heavy gradients, and dense dashboard tiles.
- Use institutional blue consistently across the shell and cards. Red must not appear in ordinary navigation, section markers, language selection, routine confirmation dialogs, or the footer.
- Use icons only alongside meaningful labels. Never make color or an icon the only indication of status or action.

## 4. Page shell

### Header

- Use a **white institutional identity band**. On desktop, show the approved emblem/logo, the official ministry name, and a smaller `Portail des ressources humaines` title. The public site also uses multilingual Republic/ministry text; include the approved institutional wording when supplied, while keeping this portal header compact. Place the language switch and signed-in account control at the right.
- Keep the identity header compact. Place authenticated navigation in a **white sidebar**, beside the content. Mark the current section with institutional blue and white text; use a pale blue hover state with dark blue text and a visible border accent. Detail pages keep their parent section selected.
- For signed-out pages, show only the identity, language switch, and assistance link. For signed-in pages, show role-appropriate navigation. The account menu contains `Mon profil` and `Se déconnecter`.
- At widths of 900 px or less, keep the emblem and portal name visible and collapse the sidebar behind a labeled `Menu` button that also names the current section. The expanded menu sits in the page flow; it must not cover the form. Opening or closing it must preserve entered form values. Escape closes it and returns focus to the menu button. Keep the language switch reachable.

### Main area

- Anchor a **288 px** sidebar to the physical left edge of the desktop screen for employee, RH and administration workspaces. Start it directly below the header with no gap; keep the content's 28 px top spacing. Keep the sidebar sticky at the top while scrolling, without a second scroll area inside it. On short screens, the page itself scrolls to reach every link. Cap the content area at roughly **1,200 px**, with **24 px** spacing on its right and **16 px** margins on mobile. Signed-out pages keep a centered form without the sidebar.
- Put a clear page title at the top, followed by one sentence of guidance only when needed. Use breadcrumbs on deeper RH pages, not on every employee page.
- Document and leave request forms use the **full available content width beside the sidebar**, including their step indicator, review and confirmation. Use a shared request layout with generous card padding, two field columns on desktop and one on mobile. Keep grouped content readable; do not stretch the login card or modal forms to the workspace width. RH tables can use the full container width.
- Leave enough empty space between groups. Avoid the public site's news carousel or image-heavy layout inside the authenticated portal.

### Footer

- Use a **compact light footer** with a thin neutral border or institutional blue rule above it. Include the official ministry name/copyright, `Assistance`, `Confidentialité`, `Accessibilité`, and a link to the public ministry site. The public site has larger RH and contact link groups; link to the relevant public pages instead of duplicating its full site map here.
- Add approved contact details only after RH confirms them. Never place employee information or internal system details in the footer.
- Keep the footer at the bottom of short pages without making it sticky over forms or tables.

## 5. Navigation by audience

| Workspace | Sidebar groups and actions |
| --- | --- |
| Employee | `Accueil`; **Faire une demande** → `Demander un document`, `Demander un congé`; **Suivre mes demandes** → `Demandes de documents`, `Demandes de congé`; `Mes documents délivrés`; `Aide`. `Mon profil` is in the header. |
| RH | `Tableau de bord`; **Traiter les demandes** → documents, congés, délivrance; **Gestion du personnel** → employés, carrières, paie; historique; aide. |
| Administration | `Tableau de bord`; **Gestion des accès** → demandes de comptes, utilisateurs; **Gestion des services** → catalogue de documents, types de congé; historique; aide. |

Use one shared navigation definition and renderer for all roles. Use labeled icons from the shared local icon set. Active and hover states, spacing, keyboard focus and responsive behavior must match in every workspace. Retain the distinction between implemented modules and sketches; navigation does not make an unfinished module operational.

Show only sections the signed-in user may actually open. A user who is both an employee and an RH agent can have a clearly labeled workspace switch; do not mix personal requests with the RH processing queue on one page.

## 6. Employee screens

### Sign-in

- Center a single white card under the institutional header. Include username, password, `Se connecter`, and an assistance path for access problems.
- Show concise field errors next to the relevant field. Do not reveal whether a username exists. Keep the form usable without a mouse.

### Employee dashboard

- Start with **`Que souhaitez-vous faire ?`** and two large, labeled task cards: **`Demander un document`** and **`Demander un congé`**. Each card gives a short explanation of the action.
- Put small count badges beside the employee sidebar links for pending document requests, pending leave requests and issued documents available to download. Count only that employee's records; hide zero counts and counts whose source is loading or unavailable. Keep the badges legible in the active blue link and in Arabic. The related list provides the retry action when its source is unavailable.
- Below, show up to three recent document and leave requests with their type, reference, date, status, a short next-step explanation and a `Voir la demande` action. Only show the signed-in employee's records. Empty states explain where to start. Do not invent processing deadlines.
- Show each recent request in its own white card, separated by a gap on the gray background. Keep the quick actions visually prominent. Do not add a bottom assistance promotion to the employee home page; the help page remains accessible through navigation and the footer.
- Do not expose salary or other sensitive details in dashboard previews unless that employee is authorized to see them.

### New document request

- Keep the flow to **three short steps at most**: `Choisir le document` → `Vérifier` → `Confirmation`. Show three clearly spaced stage cards with numbered circles, separate labels and text indicating current, completed or upcoming stages. Use institutional blue for the current stage and a green check for completed stages; announce `Étape 1 sur 3` in the selected language. Stack the stage cards compactly on mobile without truncating labels.
- Use one shared blue outlined return button with a directional arrow on all signed-in pages. Mirror its arrow in Arabic and retain the existing return destination and disabled behavior. Separate request form actions from fields with a subtle divider.
- Select one available document type per request. Prefill the employee identity from the signed-in account; show it for confirmation rather than asking the user to re-enter known data.
- First select a category, then a document from that category. Add brief help below the labeled dropdowns. Reuse the same three-step component for document and leave requests.
- The review step states the selected paper and destination employee. The final action is `Envoyer la demande`; secondary action is `Retour`.
- After submission, show a confirmation with a request reference, submission date, and a link to `Mes demandes`. For now, format the existing numeric request ID as a readable reference such as `DEM-000123`; do not assume a separate reference column exists. Prevent accidental duplicate submissions while the request is being sent.
- Do not add an upload, reason, or extra personal fields unless RH requires them and the data model is updated to store them.

### My requests and documents

- Show a list of individual cards with **reference, paper type, submitted date, current status, and `Voir la demande`**. Default to newest first. Use the same shared card renderer for recent activity, document and leave requests, account requests and issued documents. Preserve existing filters, search and action targets when changing presentation.
- Use readable French labels for the stored statuses: `Soumise`, `En cours`, `Approuvée`, `Refusée`, `Délivrée`, `Annulée`.
- A request detail page shows its status, the dated steps recorded for it, and any RH message that the employee is allowed to read. Show `Télécharger` only after issuance and authorization checks.
- Explain what each status means and what the employee can do next. Keep rejection reasons and decision history visible in request details. Preserve the selected document after a failed submission and provide a retry path without claiming success.
- `Mes documents` lists available issued files with type, issue date, reference, and a clear download action. Use a proper empty state when no document exists.

## 7. RH screens

### RH dashboard and request queue

- Show counts for `Nouvelles`, `En cours`, `À délivrer`, and `Terminées`. Each count links to a filtered list.
- The queue uses the shared request cards: request reference, employee, document type, submission date, status, handler, and one `Ouvrir` action. Keep search and filters above the list. Other data grids, such as balance calculations, personnel directories and payroll, retain their appropriate table layout.
- Give new and pending requests priority visually without flashing colors or noisy alerts. The queue should remain usable with many rows.

### Request detail and processing

- Put the employee identity and requested paper at the top, then show the current status and dated action history.
- Show only actions valid for the current state: `Prendre en charge`, `Approuver`, `Refuser`, `Délivrer`. Ask for confirmation on rejection or final issuance; require a visible reason when rejecting.
- For issuance, select or create the resulting document, verify its employee and reference, then mark the request `Délivrée`. Store a rejection explanation in the corresponding `workflow_actions.comments` entry. The RH view should show who performed each step and when.
- Place sensitive actions behind server-side role checks. Hiding a button in the UI is not authorization.

### Other RH modules

- Reuse the same header, page-title, filter, table, detail, and form patterns for employee records, career events, leave, attestations, and payroll.
- Show these modules in navigation only as the corresponding functionality is implemented. Payroll and audit views require narrower permissions than the general request queue.

## 8. Shared components and behavior

- **Buttons:** one action-blue primary action per form; neutral outlined secondary action. Use critical red only for destructive actions such as deletion or rejection, never for a routine button. A disabled button includes a short explanation if the reason is not obvious. Keep targets at least about **44 px high**.
- **Inputs:** visible label above every field, helpful example text where needed, clear required marker, visible focus ring, and inline errors that explain how to fix the entry. Do not use placeholder text as the only label.
- **Status chips:** include the written status. Use blue/neutral for work in progress, green for issued, and critical red only for rejected or severe error states. Keep chip shapes and wording consistent across employee and RH screens.
- **Feedback:** after submit, approval, rejection, or issuance, show a short confirmation and the next useful link. Preserve entered data after a validation error. Provide loading and empty states.
- **Tables:** concise headers, readable row spacing, clear sorting where offered, pagination or incremental loading for long RH lists. On narrow screens, switch to labeled summary cards instead of squeezing a wide table.
- **Files:** show type, reference, issue date, and download action. Do not expose raw storage paths or put confidential file links in public pages.

## 9. Responsive, language, and accessibility requirements

- Design for **desktop, tablet, and phone**. At phone width, use one content column, a compact header, full-width form actions, and cards for request lists. No horizontal scrolling for normal tasks.
- French is the initial interface language. Provide **French, English and Arabic** switches in the header. Arabic keeps the sidebar on the physical left, while its text and main content read right to left; mirror directional arrows and translate labels, guidance, errors, statuses, dates and file actions.
- Every action must be reachable by keyboard. Provide a visible focus style, meaningful page headings, explicit field labels, text alternatives for logos, and status messages that screen readers can announce.
- Maintain readable contrast on white and pale-gray surfaces. Keep institutional blue and action blue distinguishable, including on mobile and in Arabic layout. Never rely on color alone to communicate approval or rejection.
- Keep wording direct: `Demander un document`, `Mes demandes`, `Délivrer`, `Télécharger`. Avoid internal database terms such as `entity_type` or `document_request_id` in user-facing labels; display a readable reference instead.

## 10. Alignment with the current database

| UI concern | Existing schema support | Implementation note |
| --- | --- | --- |
| Signed-in user and role | `users`, `user_roles`, `roles`, `role_permissions` | Enforce permissions on the server, including employee ownership. |
| Employee identity | `employees` | Prefill request identity from the authenticated account. |
| Paper request and RH handler | `document_requests` | Store one request per selected paper; keep the visible status in sync with actions. |
| Issued file | `documents`, `attestations`, `document_requests.issued_document_id` | Verify that the delivered file belongs to the same employee. |
| Request timeline | `workflow_actions` | Use a consistent `entity_type` value for document requests and record each meaningful transition. |
| Security trace | `audit_logs` | Log sensitive reads, edits, approval, issuance, and downloads in application logic. |

The schema currently stores a `document_type` string rather than a catalog of allowed request types. The application should present an RH-approved list and validate it on the server. The schema does not automatically write workflow or audit records.

## 11. Acceptance checklist for the UI agent

- [ ] Header, navigation, and footer follow one consistent institutional style on every screen.
- [ ] Navigation, card accents, ordinary dialogs, language selection, and footer use institutional blue rather than decorative red; red is limited to destructive or critical feedback.
- [ ] Employee and RH navigation are distinct and permission aware.
- [ ] Administration follows the same sidebar design; detail pages identify their parent section.
- [ ] Opening and closing the mobile menu preserves form values; Escape restores focus; keyboard users can skip directly to content.
- [ ] An employee can find `Demander un document` immediately and complete the request in at most three clear steps.
- [ ] Employees can understand request status and find issued documents without contacting RH.
- [ ] RH staff can find, filter, open, process, and trace a request from one coherent queue.
- [ ] Every form has labels, validation messages, keyboard focus, loading, empty, and success states.
- [ ] French, English and Arabic layouts remain readable on desktop and mobile.
- [ ] No confidential employee data or raw file path appears in public UI or another employee's view.

## Reference note

This brief uses the two screenshots supplied with the request and the links above. The public ministry site was checked for its navigation, multilingual identity, and footer content. MarkabatiDZ did not load through the available browsing tool, so its visual guidance comes from the supplied screenshot. The public site's news content is not a requirement for this private RH portal.
