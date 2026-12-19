// API description shown at /api/docs. Bump `version` every phase.
const ok = (description: string) => ({ 200: { description } });
const secured = { security: [{ bearer: [] }] };

export const openapi = {
  openapi: '3.0.3',
  info: { title: 'Workforce & Payroll API', version: '0.3.0', description: 'Multi-site construction workforce, attendance, leave and payroll. Every company is isolated inside the database. What the platform owner does is logged only for the platform owner.' },
  servers: [{ url: '/' }],
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  paths: {
    '/health/live': { get: { summary: 'The API process is running', responses: ok('ok') } },
    '/health/ready': { get: { summary: 'The API can reach the database', responses: { 200: { description: 'ready' }, 503: { description: 'database unavailable' } } } },
    '/api/v1/themes': { get: { summary: 'Colour themes users can pick', responses: ok('List of themes') } },
    '/api/v1/meta': { get: { summary: 'Modules, list kinds, settings and number series', responses: ok('Registries') } },
    '/api/v1/auth/login': { post: { summary: 'Sign in with User ID and password; returns a token, or { phoneCode: true } when a code is needed (send again with "code": from the phone, or a recovery code)', responses: { 200: { description: 'token' }, 401: { description: 'wrong User ID or password' }, 423: { description: 'locked after too many wrong passwords' } } } },
    '/api/v1/auth/logout': { post: { ...secured, summary: 'Sign out on every device', responses: ok('ok') } },
    '/api/v1/auth/me': { get: { ...secured, summary: 'Signed-in user, company, settings, theme, sites and permissions', responses: ok('me') } },
    '/api/v1/auth/me/theme': { put: { ...secured, summary: 'Save my theme', responses: ok('ok') } },
    '/api/v1/auth/me/screen-size': { put: { ...secured, summary: 'Save my screen size ({ screenSize: "normal" | "compact" | "large" })', responses: ok('screenSize') } },
    '/api/v1/auth/me/password': { put: { ...secured, summary: 'Change my password; returns a fresh token', responses: ok('token') } },
    '/api/v1/auth/me/phone-code/start': { post: { ...secured, summary: 'Phone code, step 1: { password }; returns the key and link for the QR code', responses: ok('key, link') } },
    '/api/v1/auth/me/phone-code/confirm': { post: { ...secured, summary: 'Phone code, step 2: { code } switches it on; returns recovery codes (shown once) and a fresh token', responses: ok('recoveryCodes, token') } },
    '/api/v1/auth/me/phone-code/off': { post: { ...secured, summary: 'Switch my phone code off ({ password, code })', responses: ok('ok') } },
    '/api/v1/auth/me/phone-code/recovery': { post: { ...secured, summary: 'New recovery codes ({ password, code }); the old ones stop working', responses: ok('recoveryCodes') } },
    '/api/v1/users/{id}/phone-code/off': { post: { ...secured, summary: "Super Administrator: switch off a user's phone code (lost phone)", responses: ok('ok') } },
    '/api/v1/platform/companies': {
      get: { ...secured, summary: 'Platform owner: list companies (?q= search)', responses: ok('companies') },
      post: { ...secured, summary: 'Platform owner: create a company with first site and owner', responses: { 201: { description: 'created' } } },
    },
    '/api/v1/platform/companies/{id}': {
      put: { ...secured, summary: 'Platform owner: change a company (profile, modules, status, assigned settings)', responses: ok('company') },
      delete: { ...secured, summary: 'Platform owner: delete a company nobody has worked in yet', responses: { 200: { description: 'deleted' }, 409: { description: 'in use: suspend instead' } } },
    },
    '/api/v1/platform/companies/{id}/owner-password': { put: { ...secured, summary: "Platform owner: reset the Super Administrator's password", responses: ok('ok') } },
    '/api/v1/platform/brand/logo': { put: { ...secured, summary: 'Platform owner: set ({ logo: data URL, PNG/JPG/WebP, 300 KB }) or remove ({ logo: null }) the logo; with which = group, the group logo on the sign-in page', responses: ok('brand') } },
    '/api/v1/brand': { get: { summary: 'Public: branding (name, tagline, colour, logo, support contact, print footer) for the sign-in page', responses: ok('brand') } },
    '/api/v1/platform/settings': {
      get: { ...secured, summary: 'Platform owner: default settings for companies', responses: ok('settings') },
      put: { ...secured, summary: 'Platform owner: change default settings', responses: ok('settings') },
    },
    '/api/v1/platform/themes': {
      get: { ...secured, summary: 'Platform owner: all themes', responses: ok('themes') },
      post: { ...secured, summary: 'Platform owner: add a theme', responses: { 201: { description: 'created' } } },
    },
    '/api/v1/platform/themes/{id}': {
      put: { ...secured, summary: 'Platform owner: change a theme', responses: ok('theme') },
      delete: { ...secured, summary: 'Platform owner: delete an unused theme', responses: ok('deleted') },
    },
    '/api/v1/search': { get: { ...secured, summary: 'Universal search (?q= text, amount or date) across everything the user may see', responses: ok('hits') } },
    '/api/v1/company': {
      get: { ...secured, summary: 'Super Administrator: company profile and settings', responses: ok('company') },
      put: { ...secured, summary: 'Super Administrator: change profile and company settings', responses: ok('company') },
    },
    '/api/v1/projects': {
      get: { ...secured, summary: 'Projects the user may see (?q= search). Needs projects.view in a site', responses: ok('projects') },
      post: { ...secured, summary: 'Add a project (projects.edit)', responses: { 201: { description: 'created' } } },
    },
    '/api/v1/projects/{id}': {
      put: { ...secured, summary: 'Change a project (projects.change in every one of its sites)', responses: ok('project') },
      delete: { ...secured, summary: 'Delete a project without sites (projects.delete)', responses: { 200: { description: 'deleted' }, 409: { description: 'has sites' } } },
    },
    '/api/v1/sites': {
      get: { ...secured, summary: 'Sites the user may see, with the people who run them, past and present (?q= search)', responses: ok('sites') },
      post: { ...secured, summary: 'Add a site to a project (projects.edit). Users marked "also in new sites" get their rights there', responses: { 201: { description: 'created' } } },
    },
    '/api/v1/sites/people-options': { get: { ...secured, summary: 'Names of active users, to choose who runs a site', responses: ok('people') } },
    '/api/v1/sites/{id}': {
      put: { ...secured, summary: 'Change a site (projects.change there). people = who runs it now; anyone left out gets an end date', responses: ok('site') },
      delete: { ...secured, summary: 'Delete an unused site (projects.delete there); never the Head Office', responses: { 200: { description: 'deleted' }, 409: { description: 'in use' } } },
    },
    '/api/v1/employees': {
      get: { ...secured, summary: 'Employees at the sites the user may see, in pages. ?category=labor|staff &q= &siteId= &projectId= &designationId= &departmentId= &status=working|left|all &page= &pageSize=. Pay and bank details only with wages.view', responses: ok('page of employees') },
      post: { ...secured, summary: 'Add a worker or staff member (employees.edit at the site; a wage needs wages.change). Without a number the next one is given', responses: { 201: { description: 'created' }, 409: { description: 'CNIC already on another record' } } },
    },
    '/api/v1/employees/sites': { get: { ...secured, summary: 'Sites to filter by and to add people to', responses: ok('sites') } },
    '/api/v1/employees/next-number': { get: { ...secured, summary: 'The next free employee number (?category=), as a suggestion', responses: ok('number') } },
    '/api/v1/employees/{id}': {
      get: { ...secured, summary: 'One employee with sites and, with wages.view, the wage history', responses: ok('employee') },
      put: { ...secured, summary: 'Change the details (employees.change)', responses: ok('employee') },
      delete: { ...secured, summary: 'Delete a record made by mistake (employees.delete)', responses: { 200: { description: 'deleted' }, 409: { description: 'in use' } } },
    },
    '/api/v1/employees/{id}/pay': { post: { ...secured, summary: 'New wage or salary from a date on (wages.change; before today also entry.backdate)', responses: { 201: { description: 'employee' } } } },
    '/api/v1/employees/{id}/pay/{payId}': { delete: { ...secured, summary: 'Remove a wage entered by mistake (wages.change)', responses: ok('employee') } },
    '/api/v1/employees/{id}/leave': { post: { ...secured, summary: 'Record the last day of work (employees.change)', responses: ok('employee') } },
    '/api/v1/employees/{id}/come-back': { post: { ...secured, summary: 'Works again from a date, at a site', responses: ok('employee') } },
    '/api/v1/sites/{id}/people/{personId}/rights': { post: { ...secured, summary: 'Super Administrator: give the timekeeper of a site the Timekeeper rights there', responses: ok('ok') } },
    '/api/v1/users': {
      get: { ...secured, summary: 'Super Administrator: users with site access (?q= search)', responses: ok('users') },
      post: { ...secured, summary: 'Super Administrator: add a user', responses: { 201: { description: 'created' } } },
    },
    '/api/v1/users/{id}': {
      put: { ...secured, summary: 'Super Administrator: change a user (password optional)', responses: ok('user') },
      delete: { ...secured, summary: 'Super Administrator: delete a user who has entered nothing', responses: { 200: { description: 'deleted' }, 409: { description: 'in use' } } },
    },
    '/api/v1/lists/{kind}': {
      get: { ...secured, summary: 'Entries of a company list (designations, departments, document types, ...)', responses: ok('entries') },
      post: { ...secured, summary: 'Add an entry (Super Administrator)', responses: { 201: { description: 'created' } } },
    },
    '/api/v1/lists/{kind}/{id}': {
      put: { ...secured, summary: 'Change an entry, including its extra fields (Super Administrator)', responses: ok('entry') },
      delete: { ...secured, summary: 'Delete an entry not used anywhere (Super Administrator)', responses: { 200: { description: 'deleted' }, 409: { description: 'in use' } } },
    },
    '/api/v1/manifest.webmanifest': {
      get: { summary: 'Web app manifest for Add to Home screen (public; name and colour from the branding)', responses: ok('manifest') },
    },
    '/api/v1/auth/me/favorites': { put: { ...secured, summary: 'Your favourite menu pages, in order ({ paths: ["/attendance/daily", ...] }, at most 40)', responses: ok('favorites') } },
    '/api/v1/auth/me/create-menu': { put: { ...secured, summary: 'The actions you picked for the Create menu ({ keys: ["site", ...] }; empty = all you may use)', responses: ok('keys') } },
    '/api/v1/number-formats': { get: { ...secured, summary: 'Super Administrator: every document series with prefix, format, digits and the next number in a site (?siteId)', responses: ok('formats') } },
    '/api/v1/number-formats/{code}': { put: { ...secured, summary: 'Super Administrator: change prefix, format ({PREFIX} {SITE} {YY}/{YYYY} {SEQ}) and digits of a document series', responses: ok('format') } },
    '/api/v1/audit': { get: { ...secured, summary: 'Super Administrator: the audit log (?from, to, entity, action, userId, q, page; 100 a page)', responses: ok('audit') } },
    '/api/v1/platform/audit': { get: { ...secured, summary: 'Platform owner: the audit log of every company and the platform (?companyId or platform, from, to, entity, action, q, page)', responses: ok('audit') } },
    '/api/v1/backups': {
      get: { ...secured, summary: 'Super Administrator: this company\'s backups (newest first)', responses: ok('backups') },
      post: { ...secured, summary: 'Super Administrator: back up now (one .json.gz file with all the company\'s data)', responses: { 201: { description: 'created' } } },
    },
    '/api/v1/backups/{name}/download': { get: { ...secured, summary: 'Super Administrator: download a backup file', responses: ok('file') } },
    '/api/v1/backups/{name}/restore': { post: { ...secured, summary: 'Super Administrator: replace all the company\'s data with a stored backup (safety copy first; audit log kept; others signed out)', responses: ok('restored') } },
    '/api/v1/backups/restore': { post: { ...secured, summary: 'Super Administrator: restore from an uploaded backup file (raw body, application/octet-stream, up to 200 MB)', responses: ok('restored') } },
    '/api/v1/backups/{name}': { delete: { ...secured, summary: 'Super Administrator: delete a backup (not a daily one)', responses: ok('deleted') } },
    '/api/v1/platform/backups': { get: { ...secured, summary: 'Platform owner: companies with their backups, whole-database copies, schedule and last run', responses: ok('backups') } },
    '/api/v1/platform/backups/run': { post: { ...secured, summary: 'Platform owner: back up everything now (a file per company, a whole-database copy, old daily copies removed)', responses: ok('run') } },
    '/api/v1/platform/backups/database': { post: { ...secured, summary: 'Platform owner: copy the whole database with pg_dump', responses: { 201: { description: 'created' } } } },
    '/api/v1/platform/backups/database/{name}/download': { get: { ...secured, summary: 'Platform owner: download a whole-database copy', responses: ok('file') } },
    '/api/v1/platform/backups/database/{name}': { delete: { ...secured, summary: 'Platform owner: delete a whole-database copy', responses: ok('deleted') } },
    '/api/v1/platform/backups/companies/{id}': {
      get: { ...secured, summary: 'Platform owner: one company\'s backups', responses: ok('backups') },
      post: { ...secured, summary: 'Platform owner: back up one company now', responses: { 201: { description: 'created' } } },
    },
    '/api/v1/platform/backups/companies/{id}/{name}/download': { get: { ...secured, summary: 'Platform owner: download a company backup', responses: ok('file') } },
    '/api/v1/platform/backups/companies/{id}/{name}/restore': { post: { ...secured, summary: 'Platform owner: restore a company from a stored backup (all its users signed out)', responses: ok('restored') } },
    '/api/v1/platform/backups/companies/{id}/restore': { post: { ...secured, summary: 'Platform owner: restore a company from an uploaded file (raw body)', responses: ok('restored') } },
    '/api/v1/platform/backups/companies/{id}/{name}': { delete: { ...secured, summary: 'Platform owner: delete a company backup (daily ones too)', responses: ok('deleted') } },
  },
};
