import { Download, Printer } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

// What to ask the department for, and what each item unlocks. Templates come from the Data Manager.
const REQUESTS = [
  { who: 'Civil Supplies Department', what: 'Rice, Dal and P. Oil dispatches: MLS Point → FP Shop → Anganwadi Centre',
    fields: 'Challan / trip no., commodity, MLS point code, FP shop code, AWC code, quantity, vehicle no., dispatch date-time, expected delivery, FP shop receipt date-time, AWC receipt date-time, quantity received',
    unlocks: 'Live tracking of the MLS leg, On Time / Delayed / Delivered, delay prediction and alerts for Rice, Dal and P. Oil', template: 'movements', priority: 'Essential' },
  { who: 'WD&CW (ICDS) / suppliers', what: 'Milk, Eggs, Nutrition Kits and Balamrutham dispatches: stock point / godown → AWC',
    fields: 'Same columns as above (source = stock point or supplier), plus quantity distributed to beneficiaries if recorded',
    unlocks: 'Tracking to the AWC doorstep and on to beneficiaries; stock days left; stock-out alerts', template: 'movements', priority: 'Essential' },
  { who: 'Civil Supplies and WD&CW', what: 'Past dispatches with receipt dates for the last 6–12 months (same format)',
    fields: 'Every dispatch with its receipt date, including late and unconfirmed ones',
    unlocks: 'Training the delay prediction model and measuring it against the 90% accuracy target (it needs history with both on-time and late cases)', template: 'movements', priority: 'Essential' },
  { who: 'WD&CW (ICDS)', what: 'Delivery schedule / time allowed per commodity',
    fields: 'For each commodity and route: dispatch day(s) and days allowed to reach the AWC',
    unlocks: 'The expected delivery time when a record has none (today assumed 72 hours), so On Time / Delayed is judged against the department\'s own rule', priority: 'Essential' },
  { who: 'WD&CW (ICDS)', what: 'AWC sector master for the pilot projects',
    fields: 'AWC code, AWC name, sector code and name, project, district, GPS',
    unlocks: 'Correct Sector level in every dashboard and supervisor logins by sector (most AWCs have no sector in the statewide file)', template: 'awc_sectors', priority: 'Essential' },
  { who: 'WD&CW (ICDS)', what: 'Officials for the pilot area',
    fields: 'Name, role (Supervisor, CDPO/BCA, DCDA, DPA, State), mobile number, sector / project / district',
    unlocks: 'Real official logins, each limited to their own area; alerts reach the right person', priority: 'Essential' },
  { who: 'WD&CW (ICDS)', what: 'Anganwadi worker mobile numbers for the pilot centres',
    fields: 'AWC code, worker name, mobile number',
    unlocks: 'Worker app login, one-tap receipt confirmation, IVR calls', priority: 'Essential' },
  { who: 'Suppliers / transporters', what: 'Supplier, driver and vehicle assignments',
    fields: 'Supplier code and name, commodity, driver, vehicle no., sector served',
    unlocks: 'Vehicle and supplier history in delay prediction; pay-on-proof statements by driver and vehicle', template: 'suppliers', priority: 'Important' },
  { who: 'POSHAN Tracker (WD&CW)', what: 'Beneficiaries and take-home ration per AWC, monthly',
    fields: 'AWC code, pregnant women, lactating mothers, children 6 m–3 y and 3–6 y, THR issued',
    unlocks: 'People affected by each delay or stock-out; distribution coverage; demand per centre', priority: 'Important' },
  { who: 'WD&CW (GO)', what: 'Current ration norms per beneficiary for each commodity',
    fields: 'Quantity per beneficiary per day / month for Rice, Dal, P. Oil, Milk, Eggs, Balamrutham, Nutrition Kits; buffer stock rule',
    unlocks: 'Days of stock left and suggested indent from the official norm instead of assumptions', priority: 'Important' },
  { who: 'WD&CW (IT)', what: 'SMS gateway (DLT-registered template) and IVR provider',
    fields: 'Provider, sender ID, approved OTP and alert templates',
    unlocks: 'Real OTP SMS (today the code is shown on screen) and alert messages to officials', priority: 'For rollout' },
  { who: 'WD&CW (ICDS)', what: 'Confirmation of the three pilot projects (rural, urban, tribal)',
    fields: 'Project names and AWC list (about 1,000 centres)',
    unlocks: 'The pilot scope; the system currently covers Rajam, Nandyal Urban and Kurupam (949 AWCs)', priority: 'Essential' },
]

const PRIORITY_COLOR = { Essential: '#9A3412', Important: '#0369A1', 'For rollout': '#475569' }

export default function DataRequest() {
  return (
    <div>
      <PageHeader
        title="Data Request"
        subtitle="What we need from the department to run the PoC on real data. Every screen already accepts these files; upload them in the Data Manager and the system recalculates."
        tag="FOR THE DEPARTMENT"
        actionButton={<button className="btn btn-outline no-print" onClick={() => window.print()}><Printer size={14} style={{ marginRight: 6 }} />Print</button>}
      />
      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>#</th><th>What</th><th>From</th><th>Fields</th><th>What it unlocks</th><th>Priority</th><th className="no-print">Template</th></tr></thead>
            <tbody>
              {REQUESTS.map((r, i) => (
                <tr key={i}>
                  <td style={{ color: '#94A3B8', fontWeight: 700 }}>{i + 1}</td>
                  <td style={{ fontWeight: 700, maxWidth: 220 }}>{r.what}</td>
                  <td style={{ fontSize: 12 }}>{r.who}</td>
                  <td style={{ fontSize: 12, color: '#334155', maxWidth: 300 }}>{r.fields}</td>
                  <td style={{ fontSize: 12, color: '#334155', maxWidth: 300 }}>{r.unlocks}</td>
                  <td style={{ fontSize: 12, fontWeight: 700, color: PRIORITY_COLOR[r.priority], whiteSpace: 'nowrap' }}>{r.priority}</td>
                  <td className="no-print">{r.template && (
                    <a className="btn btn-outline" style={{ padding: '4px 10px', fontSize: 12, whiteSpace: 'nowrap' }} href={api.dataTemplateUrl(r.template)}>
                      <Download size={12} style={{ marginRight: 4 }} />CSV
                    </a>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p style={{ fontSize: 12, color: '#64748B', marginBottom: 20 }}>
        Files can be CSV or Excel. Column names are matched flexibly (for example "AWC Code", "awc_id" or "AWCID"), dates may be in any common format,
        and every row is checked before loading. Nothing is replaced until the check passes, and the previous file is kept as a backup.
      </p>
    </div>
  )
}
