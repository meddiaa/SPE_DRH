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
| [Algerian Ministry of Energy](https://www.energy.gov.dz/en) | Prominent Republic and ministry identity at the top of the page. Use that institutional hierarchy with the portal’s approved Hydrocarbons ministry name and supplied Algerian flag. |

The browser tabs, address bar, taskbar, news photography, and advertising-like content are **not** part of the portal's design. The screenshots do not show a footer, so the footer below is a proposed portal component. Color values are approximate visual matches, not official brand specifications; replace them with approved brand tokens if the ministry supplies them.

**Design principle:** put the user's next task in the first screenful. Keep pages calm, with one clear primary action. Prefer short translated labels, ordinary words, and visible status text over decorative effects. The portal initially opens in Arabic with RTL layout; language choices are Arabic, French, then English. Keep an explicitly chosen language during navigation and presentation role switches.

## 3. Color, type, and spacing

| Token | Suggested value | Use |
| --- | --- | --- |
| Institutional blue | `#185A82` | Active navigation, hover accents, card borders and markers, dialog decoration, footer rule, and other noncritical accents. |
| Institutional blue hover | `#124768` | Hover or pressed state for institutional blue; use a pale blue such as `#EAF3F8` behind dark text. |
| Action blue | `#0B70D9` | Primary form buttons, links, active request step, keyboard focus. Keep it visually distinct from institutional blue. |
| Success green | `#217C3D` | Confirmation buttons, confirmed success and issued status; maintains readable white button labels. |
| Page background | `#F2F4F6` | Main application canvas. |
| Surface | `#FFFFFF` | Header, cards, forms, tables, footer. |
| Main text | `#1F2933` | Headings and body text. |
| Secondary text | `#52606D` | Help text, dates, secondary metadata. |
| Border | `#D5DCE2` | Inputs, cards, table dividers. |
| Critical red | `#B42318` | Close/Cancel controls, destructive actions, critical errors and rejection feedback; always pair it with a clear label or accessible name. Never use red for decoration. |

- Use locally hosted **Noto Sans Arabic** (regular and bold) for Arabic UI text, including menus, labels, buttons and Arabic inputs. Use **Arial** for French/English and numerical fields. Arabic body line height is 1.7; retain standard heading/control spacing. Do not use Diwani or Monotype Corsiva in the website UI: readability takes priority over decorative lettering. Configure the two font stacks near the beginning of `styles.css`. These choices do not change supplied document letterheads, PDF fonts or the separate career-print stylesheet.
- Body text: about **16 px** with comfortable line spacing. Page titles: **28–32 px** on desktop, **24–28 px** on mobile. Section titles: **20–24 px**. Form labels: at least **14 px**, medium weight.
- Use a small spacing scale consistently: **8, 16, 24, 32 px**. Keep card corners subtle (about **6–8 px**) and shadows faint. Avoid glossy buttons, heavy gradients, and dense dashboard tiles.
- Use institutional blue consistently across the shell and cards. Red is reserved for Close/Cancel controls, destructive actions and critical feedback; it must not decorate navigation, section markers, language selection, dialog borders for routine confirmations, or the footer. A confirmation dialog has a green Confirm action and a red Cancel/Close control. Next/Review actions are blue; Back and other secondary navigation remain outlined.
- Use icons only alongside meaningful labels. Never make color or an icon the only indication of status or action.

## 4. Page shell

### Header

- Use a **white institutional header**, about 180–195 px tall including its lower controls row on desktop. Its identity band has a 136 px minimum height and stays pinned at the viewport top: the supplied Algerian flag (about 108 × 72 px), ministry logo (`assets/logo_Ministère des Hydrocarbures_fond blanc.png`, 108 × 108 px), and ministry identity remain visible while scrolling. Preserve image proportions and mirror their sides in Arabic. Show a centered Republic line at 15 px, the approved ministry name at 36 px bold, and a smaller portal title at 18 px. Place language/account controls in a separate normal-flow row below the identity: that row scrolls away beneath the fixed identity. Keep its controls keyboard-accessible by revealing the row on focus. Finish the identity band with an institutional blue rule. The same shared header serves login, employee, RH, admin, and presentation screens.
- On mobile, retain the flag and ministry logo (68 px wide) at opposite ends of a top row, then place the centered identity text underneath with a 24 px ministry title, an 11 px Republic line and a 14 px portal title. Let text and controls wrap naturally; do not truncate the ministry name or introduce horizontal scrolling. Mirror the identity layout for Arabic and avoid Arabic letter spacing. The identity remains pinned, while its language/account row scrolls normally. Place authenticated navigation in a **white sidebar**, beside the content. Mark the current section with institutional blue and white text; use a pale blue hover state with dark blue text and a visible border accent. Detail pages keep their parent section selected.
- For signed-out pages, show only the identity and language switch. For signed-in pages, show role-appropriate navigation. The account menu contains `Mon profil` and `Se déconnecter`.
- At widths of 900 px or less, keep the emblem and portal name visible and collapse the sidebar behind a labeled `Menu` button that also names the current section. The expanded menu sits in the page flow; it must not cover the form. Opening or closing it must preserve entered form values. Escape closes it and returns focus to the menu button. Keep the language switch reachable.

### Main area

- Anchor a **288 px** sidebar to the left edge of the desktop screen in French and English, and to the right edge in Arabic. Start it directly below the header controls with no gap; keep the content's 28 px top spacing. While scrolling, pin it immediately below the fixed identity and size it to the remaining visible viewport, including at the end of the content. Measure the identity after language/font/viewport changes; do not hard-code a height that clips translated text. Keep the account identity stationary inside the sidebar. Only its navigation region may overflow on short screens; use a thin native scrollbar and allow normal page scrolling at its boundaries. Native document scrolling moves the main content; do not add a second content scrollbar. Put the authenticated footer in the main column. Preserve the normal mobile menu layout in the page flow. Cap the content area at roughly **1,200 px**, with **24 px** spacing on the outer edge and **16 px** margins on mobile. Signed-out pages keep a centered form without the sidebar.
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
| Employee | `Accueil`; **Faire une demande** → `Demander un document`, `Demander un congé`; **Suivre mes demandes** → `Demandes de documents`, `Demandes de congé`; `Mes documents délivrés`. `Mon profil` is in the header. |
| RH | `Tableau de bord`; **Traiter les demandes** → documents, congés, délivrance; **Gestion du personnel** → employés, gestion des carrières, parcours professionnel, dossier professionnel; historique. |
| Administration | `Tableau de bord`; **Gestion des accès** → utilisateurs; **Gestion des services** → catalogue de documents, types de congé, référentiels de carrière; historique. |

Administrator account creation uses a three-step dialog: **Select employee → Access and credentials → Review**. Show searchable employee cards instead of combining a search field with a second employee dropdown. Keep the selected identity visible in the credentials step, explain each fixed role in a radio card, suggest an editable username, and offer optional secure password generation plus show/hide controls. Preserve valid drafts on language changes and review/back; changing employee clears passwords. Review never displays passwords. Creation requires a green confirmation button; closing a changed draft requires discard confirmation. Use the shared stepper and responsive form layout in all three languages.

Use one shared navigation definition and renderer for all roles. Use labeled icons from the shared local icon set. Active and hover states, spacing, keyboard focus and responsive behavior must match in every workspace. Retain the distinction between implemented modules and sketches; navigation does not make an unfinished module operational.

For RH, keep **Gestion des carrières / Career Management / تسيير المسار المهني** limited to civil status, initial recruitment status and current administrative status. Use a separate **Parcours professionnel / Career Progression / متابعة المسار المهني** menu containing only grade, senior-position and senior-function histories. Give **Dossier professionnel / Professional record / الملف المهني** its own independent sidebar menu for qualifications, training/retraining, special situations, end-of-employment records and the read-only termination-reasons reference. Each menu has its own toggle and active state; opening it focuses that group without replacing or clearing drafts. Keep keyboard-reachable overflow on short screens. Employee selection and linked-record actions carry the verified civil employee ID, and Back returns to the correct register. Supplement forms use the existing modal, review/confirmation, error and button styles; internal source sheet/range details belong in developer documentation, not the user flow.

Show only sections the signed-in user may actually open. A user who is both an employee and an RH agent can have a clearly labeled workspace switch; do not mix personal requests with the RH processing queue on one page.

## 6. Employee screens

### Sign-in

- Center a single white card under the institutional header. Include username, password, `Se connecter`, and an assistance path for access problems.
- Show concise field errors next to the relevant field. Do not reveal whether a username exists. Keep the form usable without a mouse.

### Employee dashboard

- Start with **`Que souhaitez-vous faire ?`** and two large, labeled task cards: **`Demander un document`** and **`Demander un congé`**. Each card gives a short explanation of the action.
- Put small count badges beside the employee sidebar links for pending document requests, pending leave requests and issued documents available to download. Count only that employee's records; hide zero counts and counts whose source is loading or unavailable. Keep the badges legible in the active blue link and in Arabic. The related list provides the retry action when its source is unavailable.
- Below, show up to three recent document and leave requests with their type, reference, date, status, a short next-step explanation and a `Voir la demande` action. Only show the signed-in employee's records. Empty states explain where to start. Do not invent processing deadlines.
- Show each recent request in its own white card, separated by a gap on the gray background. Keep the quick actions visually prominent. Do not add a bottom assistance promotion or a retired Help entry.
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
- The queue uses the shared request cards: request reference, employee, document type, submission date, status, handler, and one `Ouvrir` action. Keep search and filters above the list. Other data grids, such as balance calculations, personnel directories, retain their appropriate table layout.
- Give new and pending requests priority visually without flashing colors or noisy alerts. The queue should remain usable with many rows.

### Request detail and processing

- Put the employee identity and requested paper at the top, then show the current status and dated action history.
- Show only actions valid for the current state: `Prendre en charge`, `Approuver`, `Refuser`, `Délivrer`. Ask for confirmation on rejection or final issuance; require a visible reason when rejecting.
- For issuance, select or create the resulting document, verify its employee and reference, then mark the request `Délivrée`. Store a rejection explanation in the corresponding `workflow_actions.comments` entry. The RH view should show who performed each step and when.
- Place sensitive actions behind server-side role checks. Hiding a button in the UI is not authorization.

### Other RH modules

- Reuse the same header, page-title, filter, table, detail, and form patterns for employee records, career events, leave and attestations.
- Show these modules in navigation only as the corresponding functionality is implemented. Audit views require their dedicated permissions.

### Gestion des carrières

- Use one shared filter panel for career registers and the career personnel directory: a translated legend, four equal-width fields and both action buttons on one aligned desktop row. At widths of 1100px or less, use two field columns and put actions below; at 640px or less, stack fields and buttons. Use action blue with a search icon for `Rechercher` / `Search` / `بحث`; use an outlined neutral button with a reset icon for `Réinitialiser` / `Reset` / `إعادة ضبط`. Accessible labels and tooltips explain applying or resetting filters. Keep visible labels, 46px input/select and button heights, identical spacing, RTL alignment and LTR internal codes. Reset clears filters only; never use critical red for this action.
- The careers button opens its submenu **inside the sidebar**, preserving the current screen and unsaved fields. Show its three administrative destinations as a focused menu instead of appending them beneath all unrelated RH links. Include a translated, visibly labeled **HR navigation** control; returning restores all authorized RH actions without navigating away or losing a draft. Keep the chevron, `aria-expanded`, current parent/child highlighting, mobile behavior and mirrored Arabic indentation. Menu changes reset only navigation scroll and focus the relevant menu control; they must not move the main page. Each child opens its own personnel list following its workbook structure, with a visible `Nouveau dossier` / `New record` button. Lists show registered employees, separate from portal accounts, with pagination and filters for full name, internal code and employment status. Keep the matricule separate from the internal code; show a dash for missing values. Sensitive reads remain authorized and audited on the server. Closing a form returns to its own list.
- Its three entries are `État civil` / `Civil status` / `الحالة المدنية`, `Situation administrative au premier recrutement` / `Administrative status at initial recruitment` / `الوضعية الإدارية عند أول توظيف`, and `Situation administrative actuelle` / `Current administrative status` / `الوضعية الإدارية الحالية`.
- All three registers preserve their workbook column order in both normal and presentation modes: 24 civil, 23 initial-recruitment and 41 current-status columns, followed by one Open action. Desktop uses a keyboard-focusable horizontal table with readable wrapped headings, fixed headings, alternating pale rows and a fixed Open button with employee context in its accessible label. Mobile uses labeled cards in the same order. Keep New, filters, result count and pagination consistent. Show the saved counter under N and application record ID under ID2; do not invent identifiers. Read administrative Arabic names from the linked civil record. Display the complete NIN and NSS/social-security strings in the authorized RH civil-status list, including leading zeroes and LTR numeric direction in Arabic. Administrative lists exclude those identifiers. Return only register fields through the authorized RH API, audit returned employee IDs without recording NIN/NSS values, and keep contact details in the explicit dossier view.
- Size desktop career-register columns to their contents. Keep NIN and NSS on one unbroken line in all languages; on narrow mobile cards, put their labels above the values. The Open action displays only its button, with employee context in its accessible label; show no name, code or saved/version comment below the button. Use the shared `button--record` style: dark green text `#176A34`, pale green background `#EFF8F1`, border `#B9DBC3`, and a slightly darker background on hover. This record-navigation style is distinct from status chips. Keep version information in the database for audit and conflict protection; do not expose version history in the user interface.
- Reproduce the supplied workbook's civil-status fields as **five separate steps**: identity, birth, parents, family situation, and contact. Display a compact five-step progress bar at the top, with the current step highlighted and completed steps marked. Render only the active step's fields, then provide a full final review including the deferred internal code. Translate labels, selection options, guidance, and validation in all three languages. Arabic names read RTL; Latin names and numeric identifiers read LTR. Preserve leading zeroes in identifiers.
- Each editable civil-status field is required except number of children when marital status is single. All three career forms use normal validated step navigation.
- Selecting either single marital status disables number of children, sets it to zero and removes its required marker. Other marital statuses re-enable it. The server enforces this rule independently of the browser and rejects a forged nonzero value for a single employee.
- Birth locations use linked dropdowns in this order: wilaya → daïra → commune. Keep children disabled until their parent is selected; changing a parent clears its dependent selections without redrawing the page or losing focus. Use the locally bundled 2026 Algerian reference (69 wilayas, 1,541 communes, including the March and July 2026 official corrections); translate labels/options in FR/EN/AR while retaining stable stored Arabic names. Validate membership on the server. Never query an external service with personnel form data. Reference sources, maintenance instructions and coverage limits are documented in `database/reference/geography/README.md`.
- Arabic and Latin name fields must accept only their respective scripts, including diacritics and usual name separators. NIN must contain exactly 18 ASCII digits. Social security number must contain exactly 14 ASCII digits and start with the final two digits of the birth year. Preserve identifier strings and leading zeroes; reject letters, spaces and wrong lengths. Recheck all previous steps before review. Mark each invalid field with `aria-invalid`, a visible outline and the generic translated message “Vérifiez ce champ.” / “Please verify this field.” / “يرجى التحقق من هذا الحقل.” Do not reveal which rule failed or describe NIN extraction beneath the birth-act field.
- New internal codes are exactly 12 numerical characters: six-digit incremental sequence + last two birth-year digits + the four NIN digits at positions 11–14, counted from left to right. Copy these four digits directly and preserve leading zeroes. Birth-act number and internal code remain read-only. Preserve existing verified codes, and allocate new official codes only through an audited database transaction using a server-managed sequence. The isolated presentation can show a clearly marked fictional preview; do not invent a matricule.
- Civil-status phone number must contain exactly 10 ASCII digits starting with `05`, `06` or `07`. Keep it as a string to preserve the initial zero. Reject spaces, letters, international prefixes and other lengths. Use the same generic translated field feedback and block Next/Review on failure.
- Use a full-width page form with two columns on desktop and one column on mobile, visible labels, clear section headings, and a review screen with `Modifier` and `Fermer`. Each civil-status step has `Suivant`, `Retour` after the first step, and a close action. Validate the current step before advancing and retain values when going back or switching language. The review offers corrections by section. Keep a visible return action. RH can fill and edit this preview; offer no delete action.
- In the normal authenticated portal, all three career forms save through the protected RH API. Show the three linked sections with saved/empty status, without version numbers or version-history controls, keep the shared confirmation popup, require a reason for corrections, and return to the relevant register after a successful save. Matricules are generated automatically using the confirmed internal-code rule; never offer a manual matricule field. RH may create and modify, with no deletion action. Presentation remains unsaved. Clear drafts, decrypted records and pending responses on exit, logout, role change and page hide. Never add workbook sample personnel data to public assets.
- Review section headings (identity, birth, parents, family, contact and administrative groups) use HR green `#15803D`. Keep field labels and values dark and readable. Edit from review requires the shared confirmation dialog. Saving requires confirmation; correcting saved data requires a reason. Close, Return, linked-record navigation, sidebar navigation and logout require confirmation only when editable values differ from the loaded record. Cancel, the close icon and Escape preserve the draft; Next and Back do not need confirmation.
- Use the same reusable step engine for the administrative forms: **three steps** for initial recruitment (identity, recruitment, senior function) and **five steps** for current status (identity, administrative situation, grade/échelon, senior position, senior function). Render one group at a time, validate before Next, retain values on Back, and review all groups with correction actions.
- Senior-function titles are required free-text inputs, in both administrative forms and senior-function history. Categories are required dropdowns from the dossier's pinned seniority index scale. In initial/current status, keep the index read-only and update it when category or seniority changes; a title change must never replace the chosen category. Preserve the saved value when reopening a dossier.
- Linked-record navigation uses a labeled section and navigation region with the full translated sidebar titles. Frame the links in a pale green (`#F0FDF4`) panel with a light border and rounded corners. Use bold 16px green titles (#15803D), generous spacing and pale green separators (#86EFAC), with underlines on clickable titles. Mark the current section with a pale green current background (`#DCFCE7`) and dark green bottom rule (#166534), a visible current-section label and `aria-current="page"`; keep it fully readable rather than faded. Show saved/needs-completion as small plain text beneath each title, green for saved and neutral gray otherwise. Strengthen the underline on hover and retain a clear green keyboard-focus outline. Wrap the links across columns on tablet widths and stack them with horizontal separators on mobile, use logical alignment for RTL, and disable section switching during a save. Display no version numbers or history controls.
- Reproduce automatic category, index and allowance fields using the supplied workbook's reference tables. Make computed outputs read-only, recalculate when their source inputs change, and show calculation guidance beside them. Keep exact seniority headers as selection values with translated labels. Do not guess results for defective references: display unresolved calculations and explain that the workbook requires review. New official internal-code assignment waits for the confirmed coding rules and a database sequence. Browser previews do not allocate identifiers, establish legal eligibility, or save personnel changes.
- Keep the existing audited career decisions reachable through the registry dossier. Keep each workbook form's temporary draft isolated and clear it on section changes. A selected employee's existing internal code may be inherited across career forms; clear that context on leaving the career section, selecting another employee, logout or page hide. Presentation mode uses synthetic registry records only.
- Before enabling persistence, implement server-side RH authorization, validation, version checks, and transactional audit records for creation, modification, and sensitive reads. UI visibility alone does not enforce these rights.

## 8. Shared components and behavior

- Next, Back and review transitions focus and scroll to the relevant form content, offset below the fixed ministry identity. Ordinary workspace navigation starts the new content below that identity and preserves an already dismissed account/language row. Do not return the user to the controls row on each page or step. Verify with `npm.cmd run test:scroll` (installed Chrome): all roles, Arabic/French/English, desktop/mobile, short viewports, keyboard access and draft preservation.
- Preserve the selected section across refresh using an allowlisted section name in the URL fragment. Restore it only after session verification and role/permission checks; unauthorized or unknown sections fall back to the dashboard, and guests remain on login. Presentation URLs retain the demo role and section. Do not persist form drafts, personal identifiers, record contents or tokens in URLs or browser storage. On refresh, career forms return to their section register and record-detail screens return to the corresponding parent list.

- **Buttons:** use red for close and cancel actions, green for confirmation actions (including confirming a rejection or deletion), and action blue for Next or forward actions. Keep Back and return actions neutral, and preserve explicit labels that describe the action. Disabled buttons must remain readable, and every button keeps a visible keyboard focus ring and targets of at least about **44 px high**. Add a semantic `data-action` to buttons when the shared intent styles need to identify them.
- **Inputs:** visible label above every field, helpful example text where needed, clear required marker, visible focus ring, and inline errors that explain how to fix the entry. Do not use placeholder text as the only label.
- **Status chips:** include the written status. Use blue/neutral for work in progress, green for issued, and critical red only for rejected or severe error states. Keep chip shapes and wording consistent across employee and RH screens.
- **Feedback:** after submit, approval, rejection, or issuance, show a short confirmation and the next useful link. Preserve entered data after a validation error. Provide loading and empty states.
- **Tables:** concise headers, readable row spacing, clear sorting where offered, pagination or incremental loading for long RH lists. On narrow screens, switch to labeled summary cards instead of squeezing a wide table.
- **Files:** show type, reference, issue date, and download action. Do not expose raw storage paths or put confidential file links in public pages.

## 9. Responsive, language, and accessibility requirements

- On a protected API 401, clear private workspace records, drafts and pending confirmations, then show the translated sign-in/session-expired view. Preserve the display language. Do not confuse incorrect login credentials or temporary 503 failures with a revoked workspace session.
- Use shared Previous/Next pagination for requests and account lists. Normal mode filters/searches on the server and uses full server totals for badges/statistics; presentation fixtures may filter locally. Retain the list page when returning from a request. Debounce search, preserve typing focus and discard stale responses. Arabic page numbers use an LTR numeric island.

- Save the explicitly selected Arabic, French or English language in the browser and restore it on refresh in both normal and presentation modes. Arabic remains the first-visit default. Page navigation, login and role changes must preserve the choice. Store only the language preference, never personnel data or credentials; unavailable browser storage must not break the interface.

- Design for **desktop, tablet, and phone**. At phone width, use one content column, a compact header, full-width form actions, and cards for request lists. No horizontal scrolling for normal tasks.
- Arabic is the initial interface language. Provide **Arabic, French and English** switches in the header. Arabic places the sidebar on the physical right and reads the sidebar and main content from right to left; mirror directional arrows and translate labels, guidance, errors, statuses, dates and file actions.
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
- [ ] Navigation, card accents, dialog decoration, language selection and footer use institutional blue. Close/Cancel is red, Confirm is green and Next/Review is blue, consistently across all roles and languages.
- [ ] Employee and RH navigation are distinct and permission aware.
- [ ] Administration follows the same sidebar design; detail pages identify their parent section.
- [ ] Opening and closing the mobile menu preserves form values; Escape restores focus; keyboard users can skip directly to content.
- [ ] An employee can find `Demander un document` immediately and complete the request in at most three clear steps.
- [ ] Employees can understand request status and find issued documents without contacting RH.
- [ ] RH staff can find, filter, open, process, and trace a request from one coherent queue.
- [ ] Every form has labels, validation messages, keyboard focus, loading, empty, and success states.
- [ ] French, English and Arabic layouts remain readable on desktop and mobile.
- [ ] No confidential employee data or raw file path appears in public UI or another employee's view.

## Career output actions

- Place a green **Export to Excel** action alongside the register heading for authorized RH staff, using the shared success button style. It exports the filtered saved register, including other pages, with a maximum of 500 records per file. Show a translated, explicit message when narrower filters are required.
- Place a deep purple (`#6F42A6`) **Print employee record** action alongside Next and Close on the first step of each loaded saved career form, using the reusable `button--print` style to distinguish it from blue Next actions. Use a darker purple hover and a readable pale purple disabled state. Hide it on later steps and during review; restore it when returning to the first step. It prints all three saved sections in the selected language; unsaved form edits are excluded.
- Both actions use the shared confirmation dialog: green confirmation, red Cancel/Close, keyboard focus containment and Escape cancellation. Do not send a request when confirmation is cancelled. Disable duplicate actions while preparation is in progress and show generic translated errors.
- Printable dossiers use the ministry identity, readable Arial/local Noto Sans Arabic typography, green RH section headings and A4 layout. Use RTL for Arabic and preserve numerical identifiers in LTR. Do not display audit/version history or imply that the internal dossier is an approved signed document.
- Conserve paper: start dossier fields on the first page below a compact header and identity summary; do not create a separate cover page. Allow career sections and groups to flow across page boundaries, keep headings with subsequent content and keep individual field rows together. Use compact spacing and 12 mm vertical margins while preserving readable field text; never omit saved information to shorten the printout.

## Career history entry

- Keep the three history destinations inside the separate RH Career Progression submenu, with full Arabic titles and corresponding French/English labels. Each opens a searchable civil-employee selector followed by that employee's chronological history.
- Display saved names and internal code as read-only identity references. Preserve the workbook's 7/7/15 event fields and register column order; group senior-function appointment and termination fields for readability. Leave termination fields optional for ongoing appointments and require number/date pairs when a document is supplied.
- Use the shared employee-card selector in administrative forms and history lists. Show a prominent saved employee identity and links to all ten employee career sections after selection. Keep the same employee selected across those links. “Back to list” restores the originating list, including search and pagination, and never sends a selected career dossier to the dashboard. Keep pending selections visible as loading and disable repeated selection while loading.
- Use the existing modal theme: blue Review/Edit, green Confirm and red Close/Cancel. Saving, editing and discarding modified drafts require confirmation. Keep valid fields when validation fails, mark only invalid fields, and focus the first error. Calculate category/allowance immediately from the selected database snapshot and retain the saved snapshot when correcting an entry.
- Show dates and identifiers in readable LTR islands within Arabic RTL layouts. Include loading, empty, unavailable, conflict and duplicate states. After saving, return to the same employee's history; allow choosing another employee. Do not expose technical audit/revision history or deletion controls.

## Ministry paper requests

- Offer the four supplied employment/installation papers under document requests and the nine supplied leave orders under leave requests. Translate catalog labels and supporting fields in all three interface languages.
- Keep employee identity read-only and use the existing selection, review and confirmation steps. Show supplementary fields only for the selected paper; changing its type clears fields belonging to the previous type.
- RH issuance uses the existing form modal, with green confirmation, red cancellation/close, saved dossier prefills and required-field feedback. After issuance, show the download action without replacing the approved leave status.
- Employee header notifications say the paper is ready to print and instruct the employee to visit RH for the handwritten signature and DRH stamp. Show this instruction on prepared-paper details and the downloads page. Distinguish **ready, awaiting signature/stamp** from **signature/stamp declared by RH**; a download must not imply a signed PDF. RH confirms the physical act in a green confirmation modal with a red cancel/close action. Electronic signing is not part of this workflow.
- Use annotation-cleaned copies of the supplied DOCX templates for generated papers. Red formatting notes, lines and arrows are removed as requested; preserve the remaining administrative text and formatting. Fill only mapped blanks. Missing required values block preparation; never invent them. Arabic papers use saved Arabic names and Arabic linguistic fields; the French visa paper uses saved Latin names and Latin linguistic fields. Prefill available database values as soon as RH opens issuance, with field direction matching the paper language. RH supplies missing approved translations/references. Do not add demo banners/watermarks, interface warnings, instruction text, or extra signature/stamp boxes inside the document. Keep provisional-template warnings in the RH interface; unfinished generic templates cannot be issued. Papers are unsigned and must be printed for handwritten signature and DRH stamp at RH. Retain original-source and cleaned-template hashes plus the field-map trace. Use the local Word converter and visually recheck output after template changes.

## Reference note

This brief uses the two screenshots supplied with the request and the links above. The public ministry site was checked for its navigation, multilingual identity, and footer content. MarkabatiDZ did not load through the available browsing tool, so its visual guidance comes from the supplied screenshot. The public site's news content is not a requirement for this private RH portal.

## Generated ministry papers: supplied letterhead

For new papers, copy the supplied Word letterhead exactly, including its original
embedded seal, wording, formatting and fonts. Do not substitute the separate PNG
or restyle the header. Preserve its effective Word formatting when importing it
into an older model. Keep the body and its fonts/styles intact. Leave both the
top reference and delivery-date blanks empty for handwriting; retain actual
values in database/audit records. Never rewrite source files or previously issued
PDFs. Website typography uses the supplied fonts independently of PDF body fonts.

Payroll and Help are retired modules. Do not render their sidebar, header, login or footer actions, and do not reintroduce obsolete page routes. Contextual field hints used by active forms are retained.

## Contextual help

- Keep optional instructions hidden behind a small institutional-blue information icon. Place field help beside its label; keep labels and required marks visible at all times. Use one shared tooltip controller and style across employee, RH and admin pages.
- Show help on hover or keyboard focus. Allow tap/click on touch screens. Escape, an outside action or scrolling dismisses it. Hovering the help itself must keep it readable. Help must not submit a form, change a draft, navigate or close its containing dialog.
- Translate every tip into Arabic, French and English and mirror its layout with the page direction. Keep popovers within the viewport and above dialogs. Preserve inline guidance when the browser lacks popover support.
- Convert optional field help, page introductions, review reminders and status explanations. Add useful help for identifiers, Arabic/Latin names, linked birth-location choices, recorded dates, filters, passwords and automatic fields. Do not expose internal identifier-generation rules.
- Keep validation errors, loading/unavailable states, rejection reasons, selected identities, actual request data, permission failures, unsaved-change warnings and critical confirmation text visible. Do not classify a message as optional merely to hide it; use explicit essential/status semantics where needed.
- Do not persist help state, drafts or personnel data. Keep existing description IDs stable so field help and errors remain available to assistive technology.
