/* seed.js — initial data for a FRESH start (June 2026 onward).
   Empty on purpose: the old sample data was placeholder and has been removed.
   On first run the app starts with no expenses, no budgets and no projects;
   everything you add from here is real. Use the Data tab to Import a backup,
   or just start logging on the Add tab. */
"use strict";

const EVALUE_SEED = {
  data_by_date: {},
  monthly_allotment: {},
  saved_section: {},
  earnings: { projects: [], nextId: 1 }
};
