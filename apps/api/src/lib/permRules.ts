/**
 * Which permission an API call needs, for "Custom" users (Admin / Supervisor / Viewer are checked as before).
 * First matching rule wins; a call needs ANY of its permissions. No rule: GET is allowed (look-up lists), anything else is refused.
 */
type Rule = [method: string, path: RegExp, perms: string[]];

const W_VIEW = ['workers.view', 'police.view', 'attendance.view', 'timesheet.view', 'spot.view', 'depart.view', 'depart_register.view', 'board.view', 'hisab.view', 'payouts.view'];

export const RULES: Rule[] = [
  ['GET', /^\/api\/(users|settings\/whatsapp)/, []],
  ['GET', /^\/api\/dashboard/, ['dashboard.view']],
  ['GET', /^\/api\/attendance\//, ['attendance.view', 'timesheet.view', 'board.view']],
  ['POST', /^\/api\/attendance\/unlinked\/create-all/, ['workers.add']],
  ['*', /^\/api\/attendance\//, ['attendance.edit', 'timesheet.edit']],
  ['GET', /^\/api\/punch-photos/, ['attendance.view', 'workers.view']],
  ['GET', /^\/api\/diary/, ['diary.view']],
  ['*', /^\/api\/diary/, ['diary.edit']],
  ['*', /^\/api\/mobile\//, ['punch.view']],
  ['GET', /^\/api\/workers\/next-device-id/, ['workers.machine', 'workers.add', 'spot.view']],
  ['GET', /^\/api\/workers/, W_VIEW],
  ['POST', /^\/api\/workers\/spot/, ['spot.view']],
  ['POST', /^\/api\/workers\/police-status/, ['police.status']],
  ['POST', /^\/api\/workers\/bulk-delete/, ['workers.delete']],
  ['POST', /^\/api\/workers\/bulk/, ['workers.edit', 'depart.group']],
  ['POST', /^\/api\/workers\/[^/]+\/documents/, ['workers.edit', 'police.stamp']],
  ['DELETE', /^\/api\/workers\/[^/]+\/documents/, ['workers.edit']],
  ['*', /^\/api\/workers\/([^/]+\/)?(face|send-to-machines|remove-from-devices)|^\/api\/workers\/assign-device-ids/, ['workers.machine']],
  ['POST', /^\/api\/workers$/, ['workers.add']],
  ['PUT', /^\/api\/workers\/[^/]+$/, ['workers.edit']],
  ['DELETE', /^\/api\/workers\/[^/]+$/, ['workers.delete']],
  ['PUT', /^\/api\/agencies\/[^/]+\/police/, ['police.agency_details']],
  ['GET', /^\/api\/agencies\/[^/]+\/rates/, ['agencies.view']],
  ['PUT', /^\/api\/agencies\/[^/]+\/(rates|att-rules)/, ['agencies.edit']],
  ['POST', /^\/api\/agencies$/, ['agencies.add']],
  ['PUT', /^\/api\/agencies\/[^/]+$/, ['agencies.edit']],
  ['DELETE', /^\/api\/agencies\/[^/]+$/, ['agencies.delete']],
  ['*', /^\/api\/(work-types|companies|clients|sites)(\/|$)/, ['masters.edit']],
  ['GET', /^\/api\/(hisab|khata)/, ['hisab.view']],
  ['*', /^\/api\/hisab/, ['hisab.edit']],
  ['GET', /^\/api\/depart/, ['depart.view', 'depart_register.view']],
  ['POST', /^\/api\/depart\/workers\/payments/, ['depart.view', 'depart_register.view']],
  ['POST', /^\/api\/depart\/(pay|agency\/[^/]+\/pay)/, ['depart.pay']],
  ['POST', /^\/api\/depart\/(rates|salary)/, ['depart.rate']],
  ['POST', /^\/api\/depart\/.*whatsapp/, ['depart.whatsapp', 'ledger.send']],
  ['GET', /^\/api\/payouts/, ['payouts.view']],
  ['POST', /^\/api\/payments$/, ['payouts.pay', 'ledger.add', 'hisab.edit']],
  ['POST', /^\/api\/(advances|work-bills)/, ['ledger.add']],
  ['GET', /^\/api\/payments\/history/, ['payment_history.view']],
  ['PUT', /^\/api\/payments\//, ['payment_history.edit']],
  ['DELETE', /^\/api\/payments\//, ['payment_history.delete']],
  ['GET', /^\/api\/vendor-bills/, ['ledger.view']],
  ['POST', /^\/api\/vendor-bills\/pay/, ['ledger.pay']],
  ['POST', /^\/api\/vendor-bills\/[^/]+\/release/, ['ledger.release']],
  ['DELETE', /^\/api\/vendor-bill-releases\//, ['ledger.release']],
  ['DELETE', /^\/api\/vendor-bill-payments\//, ['ledger.delete']],
  ['POST', /^\/api\/vendor-bills$/, ['ledger.add']],
  ['PUT', /^\/api\/vendor-bills\//, ['ledger.edit']],
  ['DELETE', /^\/api\/vendor-bills\//, ['ledger.delete']],
  ['GET', /^\/api\/devices/, ['devices.view']],
  ['*', /^\/api\/devices/, ['devices.manage']],
  ['POST', /^\/api\/whatsapp\/send/, ['depart.whatsapp', 'ledger.send']],
];

/** null = no rule for this call. */
export function neededPerms(method: string, path: string): string[] | null {
  for (const [m, re, p] of RULES) if ((m === '*' || m === method) && re.test(path)) return p;
  return null;
}
