/**
 * Public company contact details, approved by the founder for publication (taken from the company's public website).
 * This is the ONLY place they are written. Do not add people's names, photos or biographies anywhere on the site.
 */
export const COMPANY = {
  name: "DigiTechzo",
  website: { href: "https://www.digitechzo.com/", label: "www.digitechzo.com" },
  email: "hello@digitechzo.com",
  phones: [
    { display: "+91 93451 39619", tel: "+919345139619" },
    { display: "+91 63795 54975", tel: "+916379554975" },
  ],
  addresses: [
    {
      label: "India (Development Center)",
      lines: ["DigiTechzo", "4607, Villapuram Rd, Opp. TNEB Colony", "Madurai, Tamil Nadu 625011", "India"],
    },
    {
      label: "USA (Business Center)",
      lines: ["7955 W Badura Ave", "Las Vegas, NV 89113", "United States of America"],
    },
  ],
} as const;
