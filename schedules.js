// ====== جداول المتابعة لكل باقة ======
// اليوم 1 = يوم بداية العميل.  الوقت بنظام 24 ساعة.
// لو عايز تغيّر ميعاد، غيّره هنا بس.

const TIMES = {
  night: "20:00",   // المتابعة اليومية
  morning: "10:00", // XURA - أول متابعة
  noon: "15:00",    // XURA - تاني متابعة
};

function range(from, to, step = 1) {
  const out = [];
  for (let d = from; d <= to; d += step) out.push(d);
  return out;
}

// يحوّل قائمة أيام لمتابعات
function at(days, time, label = "متابعة", special = false) {
  return days.map(day => ({ day, time, label, special }));
}

const PRIME_MONTH1 = [
  ...at(range(1, 10), TIMES.night, "متابعة يومية"),
  ...at([15, 20, 25, 30], TIMES.night, "متابعة كل 5 أيام"),
];

const XURA_MONTH1 = [
  ...range(1, 7).flatMap(d => [
    { day: d, time: TIMES.morning, label: "متابعة الصبح" },
    { day: d, time: TIMES.noon, label: "متابعة العصر" },
    { day: d, time: TIMES.night, label: "متابعة بالليل" },
  ]),
  ...at(range(8, 14), TIMES.night, "متابعة يومية"),
  ...at([21, 28], TIMES.night, "متابعة أسبوعية"),
];

const PACKAGES = {
  prime1: {
    name: "PRIME · شهر", short: "PRIME 1M", days: 30, price: 1000,
    schedule: PRIME_MONTH1,
  },
  prime3: {
    name: "PRIME · 3 شهور", short: "PRIME 3M", days: 90, price: 1500,
    schedule: [
      ...PRIME_MONTH1,
      ...at([35, 40, 45, 50, 55], TIMES.night, "متابعة كل 5 أيام"),
      ...at([60], TIMES.night, "تقرير تقدم + خطة جديدة", true),
      ...at([67, 74, 81, 88], TIMES.night, "متابعة أسبوعية"),
      ...at([90], TIMES.night, "المراجعة النهائية", true),
    ],
  },
  xura1: {
    name: "XURA · شهر", short: "XURA 1M", days: 28, price: 2000,
    schedule: XURA_MONTH1,
  },
  xura3: {
    name: "XURA · 3 شهور", short: "XURA 3M", days: 84, price: 4000,
    schedule: [
      ...XURA_MONTH1,
      ...at(range(29, 35), TIMES.night, "متابعة يومية"),
      ...at([36, 39, 42], TIMES.night, "متابعة كل 3 أيام"),
      ...at([49, 56, 63, 70, 77], TIMES.night, "متابعة أسبوعية"),
      ...at([84], TIMES.night, "المراجعة النهائية", true),
    ],
  },
};

// التنبيه لو اتأخرت: بعد كام دقيقة
const LATE_REMINDERS_MIN = [60, 120];
