export const DEFAULT_SYNONYMS = `# One group per line. Use = for "means the same" and ~ for "related, count it in part".
# Lines that start with # are ignored.
mfa = multi-factor authentication = multifactor authentication = two-factor authentication = 2fa = two-step verification = second factor
sso = single sign-on = single signon
sso ~ saml ~ oidc ~ federated login
rbac = role-based access control = role based permissions
least privilege = minimum necessary access = need to know
pentest = penetration test = pen test = ethical hacking
vulnerability scan ~ pentest
bcp = business continuity plan = business continuity
dr = disaster recovery = drp
bcp ~ dr
rto = recovery time objective
rpo = recovery point objective
backup = back up = backed up
encrypt = cipher
at rest = stored = storage
in transit = in motion = over the network = transmission = transmitted
tls = transport layer security
tls ~ ssl ~ https
kms = key management
edr = endpoint detection and response
edr ~ antivirus ~ anti-malware ~ malware protection
antivirus = anti virus = anti-malware = antimalware = malware protection
siem = security information and event management
log = audit trail = audit log
ids = intrusion detection
ids ~ ips ~ intrusion prevention
waf = web application firewall
dlp = data loss prevention = data leakage prevention
mdm = mobile device management
sdlc = software development life cycle = software development lifecycle = secure development
code review = peer review
sast = static analysis = static code analysis
dast = dynamic analysis
sca = software composition analysis = dependency scan
sbom = software bill of materials
patch = security update = software update
incident response = incident handling = incident management
breach = security breach = data breach
incident ~ breach
notify = notification = inform = alert = tell
employee = staff = personnel = workforce = worker = team member
contractor = temporary worker = freelancer
subprocessor = sub-processor
vendor = supplier = third party = third-party = subcontractor
vendor ~ subprocessor
customer = client
customer data = client data
background check = background screening = pre-employment screening = employment screening = vetting
security awareness training = security training = awareness training
offboard = termination = terminate = leaver = leave = leave the company = departure
onboard = new hire = joiner
remove = revoke = disable = deprovision
nda = non-disclosure agreement = confidentiality agreement
dpa = data processing agreement = data processing addendum
dpo = data protection officer
dpia = data protection impact assessment = privacy impact assessment
pii = personal data = personal information = personally identifiable information
gdpr = general data protection regulation
phi = protected health information = health data
delete = erase = destroy = purge = dispose = disposal = deletion = destruction = wipe
retain = retention = keep = kept
data center = data centre = datacenter = datacentre
cloud provider = hosting provider = cloud host
location = region = country = located
segregation = separation = isolation = segregate = separate = isolate
multi-tenant ~ segregation
test environment = staging = non-production
change management = change control
risk assessment = risk analysis
cyber insurance = cyber liability insurance
independent ~ external
ciso = head of security = chief information security officer = security officer
uptime = availability
sla = service level agreement
status page ~ uptime
acceptable use = aup
visitor = guest
cctv = video surveillance = security camera
workstation = laptop = computer
usb = removable media
vpn = virtual private network
wifi = wi-fi = wireless
bug bounty = responsible disclosure = vulnerability disclosure
privileged = administrator = administrative = admin
frequency = how often
log in = login = sign in = logon
annual = yearly = every year = once a year = every 12 months
approve = approval = sign off
own = owner = responsible = accountable
restore = restoration = recover
`;
