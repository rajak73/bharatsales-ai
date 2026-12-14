/**
 * Long-form guides for the public site (/guides/...). Plain data so the copy
 * can be edited without touching layout. Keep claims to general practice and
 * to what the product actually does today.
 */

export type GuideBlock =
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'table'; caption: string; headers: string[]; rows: string[][] }
  | { type: 'tip'; text: string };

export interface GuideLink {
  to: string;
  label: string;
}

export interface Guide {
  slug: string;
  title: string;
  /** Meta description and card text; keep in step with PAGE_DESCRIPTIONS in lib/seo.ts. */
  description: string;
  readMinutes: number;
  /** ISO date the guide was last reviewed. */
  updated: string;
  intro: string;
  sections: { heading: string; blocks: GuideBlock[] }[];
  /** Internal links shown after the article. */
  next: GuideLink[];
}

export const GUIDES: Guide[] = [
  {
    slug: 'beat-planning',
    title: 'How to plan sales beats for your field team',
    description:
      'A step-by-step way to group outlets into daily beats, set visit frequency and work out how many reps a territory needs, with a free calculator.',
    readMinutes: 6,
    updated: '2026-12-13',
    intro:
      'A beat is the route one sales rep covers in one working day. Good beats mean every outlet is visited on time, reps spend less time on the road and managers can see at a glance who missed what. This guide walks through planning beats from an outlet list.',
    sections: [
      {
        heading: 'Start with a clean outlet list',
        blocks: [
          { type: 'p', text: 'Every beat plan depends on the outlet list, so fix it first. For each outlet you need a name, an area or pin code, a location on the map and a rough size or monthly order value.' },
          {
            type: 'ul',
            items: [
              'Remove duplicates. The same shop often appears twice under slightly different names.',
              'Mark closed or inactive outlets so they do not take up a slot on a route.',
              'Capture the GPS location at the next visit if it is missing. A route cannot be planned around an outlet with no location.',
            ],
          },
        ],
      },
      {
        heading: 'Decide how often each outlet needs a visit',
        blocks: [
          { type: 'p', text: 'Not every outlet needs the same attention. A common approach is to group outlets by size and give each group a visit frequency.' },
          {
            type: 'table',
            caption: 'Example visit frequency by outlet size',
            headers: ['Outlet group', 'Typical share of outlets', 'Visits per month'],
            rows: [
              ['Large (top sellers)', 'About 1 in 5', '4 to 8'],
              ['Medium', 'About 2 in 5', '2 to 4'],
              ['Small', 'About 2 in 5', '1 to 2'],
            ],
          },
          { type: 'tip', text: 'These numbers are a starting point, not a rule. Use your own order history: if an outlet orders every week, a fortnightly visit loses sales.' },
        ],
      },
      {
        heading: 'Work out how many outlets fit in a day',
        blocks: [
          { type: 'p', text: 'Two numbers decide this: the minutes a rep spends inside an outlet and the minutes it takes to reach the next one. Divide the field minutes in a day by the two added together.' },
          { type: 'p', text: 'For example, with 8 field hours (480 minutes), 12 minutes per visit and 6 minutes of travel, one rep covers about 26 outlets a day. Dense city markets allow more; rural dealers spread over villages allow far fewer.' },
          { type: 'tip', text: 'Use the free beat planning calculator to try different numbers for your own territory before you draw any routes.' },
        ],
      },
      {
        heading: 'Group outlets into beats',
        blocks: [
          {
            type: 'ol',
            items: [
              'Divide the territory into clusters of nearby outlets, using roads, markets and pin codes rather than straight-line distance.',
              'Size each cluster to roughly one day of outlets from the step above. That cluster is one beat.',
              'Order the outlets on each beat so the rep moves in one direction and ends near home or the distributor.',
              'Give each beat a fixed day: for example Monday beat, Tuesday beat. Outlets learn when to expect the rep and keep stock ready.',
              'Balance the beats. A beat with twice the outlets of the others will be cut short every time.',
            ],
          },
        ],
      },
      {
        heading: 'Count the reps you need',
        blocks: [
          { type: 'p', text: 'Multiply the number of beats by how many times each must be run in a month. That gives the rep-days needed. Divide by working days per month and round up to get the number of reps.' },
          { type: 'p', text: 'If the answer is more reps than you have, lower the visit frequency for small outlets, merge thin beats, or move some small outlets to phone or WhatsApp ordering.' },
        ],
      },
      {
        heading: 'Check the plan against real visits',
        blocks: [
          { type: 'p', text: 'A beat plan is only right if reps can actually follow it. After the first two weeks, compare planned visits with actual check-ins.' },
          {
            type: 'ul',
            items: [
              'Beats where reps regularly skip the last few outlets are too long.',
              'Outlets that never get visited may be in the wrong beat or have the wrong location.',
              'Reps who finish early on one beat can take outlets from a crowded neighbouring beat.',
            ],
          },
          { type: 'p', text: 'BharatSales AI records a GPS check-in at each outlet, and its daily sales report shows visits and productive calls per rep, so this review takes minutes rather than a day of phone calls.' },
        ],
      },
    ],
    next: [
      { to: '/tools/beat-planner', label: 'Try the free beat planning calculator' },
      { to: '/guides/daily-sales-report-format', label: 'Daily sales report (DSR) format for field reps' },
      { to: '/features', label: 'How BharatSales AI handles beats and check-ins' },
    ],
  },
  {
    slug: 'daily-sales-report-format',
    title: 'Daily sales report (DSR) format for field sales reps',
    description:
      'What a daily sales report should contain, a simple DSR format you can copy, and how to get reps to fill it in every day without chasing them.',
    readMinutes: 5,
    updated: '2026-12-13',
    intro:
      'A daily sales report (DSR) tells a manager what each rep did today: where they went, what they sold and what they collected. Kept short and filled in daily, it is the most useful report a distribution business has. Here is what to put in it.',
    sections: [
      {
        heading: 'What a DSR is for',
        blocks: [
          {
            type: 'ul',
            items: [
              'Seeing which outlets were visited and which were missed.',
              'Tracking orders and collections against the day\'s target.',
              'Spotting problems early: an outlet that stopped ordering, a scheme that is not moving, stock that ran out.',
            ],
          },
          { type: 'p', text: 'If a field in the report does not help with one of these, leave it out. Long reports get filled in at night from memory, which makes them useless.' },
        ],
      },
      {
        heading: 'A simple DSR format',
        blocks: [
          { type: 'p', text: 'One row per outlet visit is enough for most teams. The summary for the day can be added up from the rows.' },
          {
            type: 'table',
            caption: 'Daily sales report, one row per outlet visit',
            headers: ['Column', 'What to enter'],
            rows: [
              ['Date and rep', 'Who made the visit and when'],
              ['Beat', 'The route planned for the day'],
              ['Outlet', 'Shop or chemist name and area'],
              ['Check-in time', 'When the rep reached the outlet'],
              ['Visit result', 'Order, no order (with reason) or outlet closed'],
              ['Order value', 'Amount booked, before tax'],
              ['Collection', 'Cash, UPI or cheque received against dues'],
              ['Remarks', 'Stock-outs, competitor activity, complaints'],
            ],
          },
          { type: 'tip', text: 'Always record a reason for "no order". Over a month, the reasons show whether the problem is price, stock, credit or the rep.' },
        ],
      },
      {
        heading: 'The day summary',
        blocks: [
          {
            type: 'ul',
            items: [
              'Outlets planned, visited and missed.',
              'Productive calls: visits that ended in an order.',
              'Total order value and number of lines or SKUs.',
              'Total collected, split by mode of payment.',
              'Time of first and last visit.',
            ],
          },
        ],
      },
      {
        heading: 'Getting reps to fill it in',
        blocks: [
          {
            type: 'ol',
            items: [
              'Make the report a by-product of work. If the rep books the order on a phone at the outlet, the DSR row already exists.',
              'Keep typing to a minimum: pick lists for visit result and no-order reasons, not free text.',
              'Let it work offline. Reps in low-network areas will not wait for a page to load.',
              'Review it. Reps stop filling reports that nobody reads. A two-line reply from the manager each evening changes that quickly.',
            ],
          },
        ],
      },
      {
        heading: 'Paper, spreadsheet or app',
        blocks: [
          { type: 'p', text: 'Paper and WhatsApp photos work for a handful of reps but cannot be added up. A shared spreadsheet is better, though reps often fill it in late and from memory.' },
          { type: 'p', text: 'In BharatSales AI the DSR is built from what reps already do in the Android app: GPS check-ins, orders and collections, including those made offline. Managers see visits, productive calls, order value and collections per rep for any day in the Reports section.' },
        ],
      },
    ],
    next: [
      { to: '/guides/beat-planning', label: 'How to plan sales beats for your field team' },
      { to: '/guides/distributor-collections', label: 'How distributors can collect payments faster' },
      { to: '/features', label: 'See the DSR and reports in BharatSales AI' },
    ],
  },
  {
    slug: 'distributor-collections',
    title: 'How distributors can collect outstanding payments faster',
    description:
      'Practical steps for distributors and field teams to reduce outlet dues: credit limits, visible outstanding at each visit, receipts on the spot and a weekly review.',
    readMinutes: 5,
    updated: '2026-12-13',
    intro:
      'For most distributors, money stuck with retailers is the biggest drag on cash flow. Collections improve when every rep knows exactly what each outlet owes before walking in, and when every payment is recorded on the spot. These steps help.',
    sections: [
      {
        heading: 'Set a credit limit for every outlet',
        blocks: [
          { type: 'p', text: 'An outlet with no limit will keep ordering on credit until a problem appears. Set a limit based on order history and payment record, and review it every few months.' },
          {
            type: 'ul',
            items: [
              'New outlets start small and earn a higher limit by paying on time.',
              'Orders that would cross the limit should wait for a manager\'s approval instead of being refused outright.',
              'Agree the credit period (for example 15 or 30 days) up front, and put it on the invoice.',
            ],
          },
        ],
      },
      {
        heading: 'Show the rep the outstanding before the visit',
        blocks: [
          { type: 'p', text: 'Reps cannot ask for money they do not know about. Before each visit, the rep should see the outlet\'s total outstanding and which invoices are overdue.' },
          { type: 'tip', text: 'Ask for the oldest invoice first. Retailers find it easier to clear one specific bill than a round total.' },
        ],
      },
      {
        heading: 'Record every payment on the spot',
        blocks: [
          {
            type: 'ol',
            items: [
              'Record cash, UPI and cheques at the outlet, against the invoices being paid.',
              'Give the retailer a receipt immediately, by SMS, WhatsApp or print.',
              'Hand over cash and cheques to the office the same day, and match them to the rep\'s entries.',
            ],
          },
          { type: 'p', text: 'Same-day records close the gap where payments are "in transit" for days, which is where most disputes start.' },
        ],
      },
      {
        heading: 'Review dues every week',
        blocks: [
          {
            type: 'table',
            caption: 'A simple weekly ageing review',
            headers: ['Age of dues', 'Action'],
            rows: [
              ['Within credit period', 'Remind at the next visit'],
              ['Up to 15 days overdue', 'Rep asks for payment at every visit'],
              ['15 to 30 days overdue', 'Manager calls; new orders need approval'],
              ['Over 30 days overdue', 'Hold new credit until the dues are cleared'],
            ],
          },
          { type: 'p', text: 'Share the same list with the rep, so the field team and the office are chasing the same outlets.' },
        ],
      },
      {
        heading: 'Make collection part of the target',
        blocks: [
          { type: 'p', text: 'If reps are paid only on sales, they will push stock to outlets that already owe money. Including collections in targets and incentives keeps sales and cash moving together.' },
          { type: 'p', text: 'BharatSales AI shows each outlet\'s dues to the rep before collection, records payments in the app even offline, holds orders that cross a credit limit for review, and lets you set targets and incentive plans that include collections.' },
        ],
      },
    ],
    next: [
      { to: '/guides/daily-sales-report-format', label: 'Daily sales report (DSR) format for field reps' },
      { to: '/guides/beat-planning', label: 'How to plan sales beats for your field team' },
      { to: '/pricing', label: 'See BharatSales AI plans' },
    ],
  },
  {
    slug: 'sales-targets-and-incentives',
    title: 'How to set sales targets and incentives for field reps',
    description:
      'How to pick target metrics, split a monthly target across reps, track the daily run rate and design incentive slabs that reward collections, not just sales.',
    readMinutes: 6,
    updated: '2026-12-14',
    intro:
      'A target tells a rep what a good month looks like. An incentive tells them it is worth the effort. Set either one badly and reps chase the wrong thing, such as pushing stock to outlets that already owe money. This guide covers choosing metrics, splitting targets and designing simple incentive slabs.',
    sections: [
      {
        heading: 'Pick the metrics that match the job',
        blocks: [
          { type: 'p', text: 'Most field sales teams need only a few metrics. Pick the ones that describe the work you actually want done.' },
          {
            type: 'table',
            caption: 'Common target metrics for field reps',
            headers: ['Metric', 'What it rewards'],
            rows: [
              ['Sales value', 'Order value booked in the period'],
              ['Visit count', 'Covering every outlet on the beat'],
              ['Productive calls', 'Visits that end in an order'],
              ['Collections', 'Money actually received from outlets'],
            ],
          },
          { type: 'tip', text: 'Use one main metric and at most one or two supporting ones. A rep with six targets ends up ignoring most of them.' },
        ],
      },
      {
        heading: 'Split the monthly target fairly',
        blocks: [
          { type: 'p', text: 'Start from the territory, not the rep. Look at what each beat sold in the same month last year and in the last three months, then add the growth you expect.' },
          {
            type: 'ol',
            items: [
              'Add up the recent sales of the outlets on each rep\'s beats.',
              'Apply the growth you want for the season, and adjust for new or closed outlets.',
              'Check that the targets add up to the company target, then share each rep\'s number before the month starts.',
            ],
          },
          { type: 'p', text: 'A target the rep sees on day one gets chased. A target announced in the second week gets argued about.' },
        ],
      },
      {
        heading: 'Track the daily run rate',
        blocks: [
          { type: 'p', text: 'The daily run rate is what a rep needs to sell each remaining working day to hit the target. It turns a monthly number into something a rep can act on today.' },
          {
            type: 'table',
            caption: 'Example: a sales value target of Rs 5,00,000 for the month',
            headers: ['Point in month', 'Achieved so far', 'Needed per remaining day'],
            rows: [
              ['Day 10 of 25', 'Rs 1,60,000', 'Rs 22,667 for 15 days'],
              ['Day 20 of 25', 'Rs 3,60,000', 'Rs 28,000 for 5 days'],
            ],
          },
          { type: 'tip', text: 'Review run rates every week. A rep who is behind on day 10 can still recover; on day 22 it is usually too late.' },
        ],
      },
      {
        heading: 'Design incentive slabs',
        blocks: [
          { type: 'p', text: 'Slabs pay more as achievement rises. They are easy to explain and they keep reps pushing after they cross 100%.' },
          {
            type: 'table',
            caption: 'A simple slab structure',
            headers: ['Achievement', 'Incentive'],
            rows: [
              ['Below 80%', 'No incentive'],
              ['80% to 99%', 'Base incentive'],
              ['100% to 119%', '1.5 times the base'],
              ['120% and above', '2 times the base'],
            ],
          },
          { type: 'p', text: 'Write the slabs down and share them before the month starts. Changing them mid-month costs more trust than any payout saves.' },
        ],
      },
      {
        heading: 'Count collections, not just sales',
        blocks: [
          { type: 'p', text: 'If incentives pay only on sales, reps will push stock to outlets that already owe money. Counting only money that has actually been received keeps sales and cash moving together.' },
          { type: 'p', text: 'BharatSales AI lets you set targets for a rep or an outlet on sales value, visits, productive calls or collections, counts only cleared collections, shows each target\'s achievement and daily run rate, and works out incentives in slabs at 80%, 100% and 120% of target.' },
        ],
      },
    ],
    next: [
      { to: '/guides/distributor-collections', label: 'How to collect outstanding payments from outlets' },
      { to: '/guides/daily-sales-report-format', label: 'Daily sales report (DSR) format for field reps' },
      { to: '/pricing', label: 'See BharatSales AI plans' },
    ],
  },
  {
    slug: 'field-staff-attendance',
    title: 'How to track field sales attendance without fake check-ins',
    description:
      'A practical way to track when field reps start and end their day, using GPS location, phone time checks and an optional selfie, and what to do about fake GPS apps.',
    readMinutes: 5,
    updated: '2026-12-14',
    intro:
      'Office attendance is easy: people walk in. Field reps start their day at the first outlet, so a register or a WhatsApp "good morning" tells you very little. This guide covers what a field attendance record should hold and how to keep it honest.',
    sections: [
      {
        heading: 'What a field attendance record should hold',
        blocks: [
          {
            type: 'ul',
            items: [
              'The time the rep started and ended the day.',
              'Where they were when they started and ended, as a GPS location.',
              'Breaks, if your policy tracks them.',
              'Optionally, a selfie at the start of the day.',
            ],
          },
          { type: 'p', text: 'Together these tell you whether the rep was in the territory and working the hours the beat needs.' },
        ],
      },
      {
        heading: 'Block the common tricks',
        blocks: [
          { type: 'p', text: 'Most fake attendance comes from a few simple tricks. Each has a simple check.' },
          {
            type: 'table',
            caption: 'Common tricks and the check for each',
            headers: ['Trick', 'Check'],
            rows: [
              ['Fake GPS app on the phone', 'Refuse check-ins from mock locations'],
              ['Changing the phone clock', 'Compare the phone time with the server time'],
              ['A colleague checks in for them', 'Ask for a selfie at check-in'],
              ['Checking in twice in one day', 'Allow one working day per rep per date'],
            ],
          },
        ],
      },
      {
        heading: 'Match attendance with visits',
        blocks: [
          { type: 'p', text: 'Attendance shows the rep was working. Visits show what they did. Read the two together: a rep who started at 9:30 but logged the first visit at 12:30 needs a conversation, not a penalty.' },
          { type: 'tip', text: 'Compare the start location with the first outlet on the beat. A long gap every day usually means the beat starts in the wrong place.' },
        ],
      },
      {
        heading: 'Keep the policy simple and fair',
        blocks: [
          {
            type: 'ol',
            items: [
              'Write down the start time, the end time and what counts as a working day.',
              'Tell reps what is recorded and why, before you switch it on.',
              'Track location only during working hours, from start of day to end of day.',
              'Review exceptions weekly, and let reps explain before any deduction.',
            ],
          },
        ],
      },
      {
        heading: 'How BharatSales AI handles attendance',
        blocks: [
          { type: 'p', text: 'In BharatSales AI, reps start and end their day in the app. It records the time and GPS location, refuses mock locations, rejects check-ins when the phone clock is more than 5 minutes off, allows one working day per rep per date and can capture a selfie at the start of the day.' },
        ],
      },
    ],
    next: [
      { to: '/guides/beat-planning', label: 'How to plan sales beats for your field team' },
      { to: '/guides/sales-targets-and-incentives', label: 'How to set sales targets and incentives for field reps' },
      { to: '/pricing', label: 'See BharatSales AI plans' },
    ],
  },
];

export function guideBySlug(slug: string): Guide {
  const guide = GUIDES.find((g) => g.slug === slug);
  if (!guide) throw new Error(`Unknown guide: ${slug}`);
  return guide;
}
