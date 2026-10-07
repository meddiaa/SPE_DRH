// Employee-free reference data extracted from Tableau2, Tableau7, Tableau13 and dropdown lists.

const deepFreeze = value => { if (Array.isArray(value)) { value.forEach(deepFreeze); } else if (value && typeof value === "object") { Object.values(value).forEach(deepFreeze); } return Object.freeze(value); };

export const gradeIndexTable = deepFreeze([
  {
    "group": "د",
    "category": 1,
    "minimumIndex": 400,
    "steps": [
      0,
      20,
      40,
      60,
      80,
      100,
      120,
      140,
      160,
      180,
      200,
      220,
      240
    ]
  },
  {
    "group": "د",
    "category": 2,
    "minimumIndex": 419,
    "steps": [
      0,
      21,
      42,
      63,
      84,
      105,
      126,
      147,
      168,
      189,
      210,
      230,
      251
    ]
  },
  {
    "group": "د",
    "category": 3,
    "minimumIndex": 440,
    "steps": [
      0,
      22,
      44,
      66,
      88,
      110,
      132,
      154,
      176,
      198,
      220,
      242,
      264
    ]
  },
  {
    "group": "د",
    "category": 4,
    "minimumIndex": 463,
    "steps": [
      0,
      23,
      46,
      69,
      93,
      116,
      139,
      162,
      185,
      208,
      232,
      255,
      278
    ]
  },
  {
    "group": "د",
    "category": 5,
    "minimumIndex": 488,
    "steps": [
      0,
      24,
      49,
      73,
      98,
      122,
      146,
      171,
      195,
      220,
      244,
      268,
      293
    ]
  },
  {
    "group": "د",
    "category": 6,
    "minimumIndex": 515,
    "steps": [
      0,
      26,
      52,
      77,
      103,
      129,
      155,
      180,
      206,
      232,
      258,
      283,
      309
    ]
  },
  {
    "group": "ج",
    "category": 7,
    "minimumIndex": 548,
    "steps": [
      0,
      27,
      55,
      82,
      110,
      137,
      164,
      192,
      219,
      247,
      274,
      301,
      329
    ]
  },
  {
    "group": "ج",
    "category": 8,
    "minimumIndex": 579,
    "steps": [
      0,
      29,
      58,
      87,
      116,
      145,
      174,
      203,
      232,
      261,
      290,
      318,
      347
    ]
  },
  {
    "group": "ب",
    "category": 9,
    "minimumIndex": 618,
    "steps": [
      0,
      31,
      62,
      93,
      124,
      155,
      185,
      216,
      247,
      278,
      309,
      340,
      371
    ]
  },
  {
    "group": "ب",
    "category": 10,
    "minimumIndex": 653,
    "steps": [
      0,
      33,
      65,
      98,
      131,
      163,
      196,
      229,
      261,
      294,
      327,
      359,
      392
    ]
  },
  {
    "group": "أ",
    "category": 11,
    "minimumIndex": 698,
    "steps": [
      0,
      35,
      70,
      105,
      140,
      175,
      209,
      244,
      279,
      314,
      349,
      384,
      419
    ]
  },
  {
    "group": "أ",
    "category": 12,
    "minimumIndex": 737,
    "steps": [
      0,
      37,
      74,
      111,
      147,
      184,
      221,
      258,
      295,
      332,
      369,
      405,
      442
    ]
  },
  {
    "group": "أ",
    "category": 13,
    "minimumIndex": 778,
    "steps": [
      0,
      39,
      78,
      117,
      156,
      195,
      233,
      272,
      311,
      350,
      389,
      428,
      467
    ]
  },
  {
    "group": "أ",
    "category": 14,
    "minimumIndex": 821,
    "steps": [
      0,
      41,
      82,
      123,
      164,
      205,
      246,
      287,
      328,
      369,
      411,
      452,
      493
    ]
  },
  {
    "group": "أ",
    "category": 15,
    "minimumIndex": 866,
    "steps": [
      0,
      43,
      87,
      130,
      173,
      217,
      260,
      303,
      346,
      390,
      433,
      476,
      520
    ]
  },
  {
    "group": "أ",
    "category": 16,
    "minimumIndex": 913,
    "steps": [
      0,
      46,
      91,
      137,
      183,
      228,
      274,
      320,
      365,
      411,
      457,
      502,
      548
    ]
  },
  {
    "group": "أ",
    "category": 17,
    "minimumIndex": 962,
    "steps": [
      0,
      48,
      96,
      144,
      192,
      241,
      289,
      337,
      385,
      433,
      481,
      529,
      577
    ]
  },
  {
    "group": "أ",
    "category": "ق ف 1",
    "minimumIndex": 1130,
    "steps": [
      0,
      57,
      113,
      170,
      226,
      283,
      339,
      396,
      453,
      509,
      565,
      622,
      678
    ]
  },
  {
    "group": "أ",
    "category": "ق ف 2",
    "minimumIndex": 1190,
    "steps": [
      0,
      60,
      119,
      179,
      238,
      298,
      357,
      417,
      476,
      536,
      595,
      655,
      714
    ]
  },
  {
    "group": "أ",
    "category": "ق ف 3",
    "minimumIndex": 1255,
    "steps": [
      0,
      63,
      126,
      188,
      251,
      314,
      377,
      439,
      502,
      565,
      628,
      690,
      753
    ]
  },
  {
    "group": "أ",
    "category": "ق ف 4",
    "minimumIndex": 1325,
    "steps": [
      0,
      66,
      133,
      199,
      265,
      331,
      398,
      464,
      530,
      596,
      663,
      729,
      795
    ]
  },
  {
    "group": "أ",
    "category": "ق ف 5",
    "minimumIndex": 1400,
    "steps": [
      0,
      70,
      140,
      210,
      280,
      350,
      420,
      490,
      560,
      630,
      700,
      770,
      840
    ]
  },
  {
    "group": "أ",
    "category": "ق ف 6",
    "minimumIndex": 1480,
    "steps": [
      0,
      74,
      148,
      222,
      296,
      370,
      444,
      592,
      518,
      666,
      740,
      814,
      888
    ]
  },
  {
    "group": "أ",
    "category": "ق ف 7",
    "minimumIndex": 1680,
    "steps": [
      0,
      84,
      168,
      252,
      336,
      420,
      504,
      672,
      588,
      756,
      840,
      924,
      1008
    ]
  }
]);

export const seniorityHeaders = deepFreeze([
  "0",
  "(2) سنتان",
  "(4) سنوات",
  "(6) سنوات",
  "(8) سنوات",
  "(10) سنوات",
  "(12) سنة",
  "(14) سنة",
  "(16) سنة",
  "(18) سنة",
  "(20) سنة",
  "(22) سنة",
  "(24) سنة"
]);

export const seniorityIndexTable = deepFreeze([
  {
    "category": "أ/1",
    "values": [
      3552,
      3729,
      3907,
      4084,
      4262,
      4440,
      4617,
      4795,
      4972,
      5150,
      5328,
      5505,
      5683
    ]
  },
  {
    "category": "أ/2",
    "values": [
      3735,
      3922,
      4109,
      4296,
      4482,
      4669,
      4856,
      5043,
      5230,
      5416,
      5603,
      5790,
      5977
    ]
  },
  {
    "category": "ب/1",
    "values": [
      3919,
      4115,
      4311,
      4507,
      4703,
      4899,
      5095,
      5291,
      5487,
      5683,
      5879,
      6075,
      6271
    ]
  },
  {
    "category": "ب/2",
    "values": [
      4103,
      4308,
      4513,
      4718,
      4923,
      5129,
      5334,
      5539,
      5744,
      5949,
      6154,
      6359,
      6564
    ]
  },
  {
    "category": "ج/1",
    "values": [
      4287,
      4501,
      4715,
      4929,
      5144,
      5358,
      5572,
      5787,
      6001,
      6215,
      6430,
      6644,
      6858
    ]
  },
  {
    "category": "ج2",
    "values": [
      4470,
      4694,
      4917,
      5141,
      5364,
      5588,
      5811,
      6035,
      6258,
      6482,
      6705,
      6929,
      7152
    ]
  },
  {
    "category": "د/1",
    "values": [
      4654,
      4887,
      5119,
      5352,
      5585,
      5817,
      6050,
      6283,
      6516,
      6748,
      6981,
      7214,
      7446
    ]
  },
  {
    "category": "د/2",
    "values": [
      4838,
      5080,
      5321,
      5563,
      5805,
      6047,
      6289,
      6531,
      6773,
      7015,
      7256,
      7498,
      7740
    ]
  },
  {
    "category": "ه/1",
    "values": [
      5021,
      5272,
      5523,
      5775,
      6026,
      6277,
      6528,
      6779,
      7030,
      7281,
      7532,
      7783,
      8034
    ]
  },
  {
    "category": "ه/2",
    "values": [
      5205,
      5465,
      5726,
      5986,
      6246,
      6506,
      6767,
      7027,
      7287,
      7547,
      7808,
      8068,
      8328
    ]
  },
  {
    "category": "و/1",
    "values": [
      5389,
      5658,
      5928,
      6197,
      6467,
      6736,
      7005,
      7275,
      7544,
      7814,
      8083,
      8353,
      8622
    ]
  },
  {
    "category": "و/2",
    "values": [
      5572,
      5851,
      6130,
      6408,
      6687,
      6966,
      7244,
      7523,
      7801,
      8080,
      8359,
      8637,
      8916
    ]
  },
  {
    "category": "ز",
    "values": [
      5756,
      6044,
      6332,
      6620,
      6907,
      7195,
      7483,
      7771,
      8059,
      8346,
      8634,
      8922,
      9210
    ]
  }
]);

export const seniorPositionAllowanceTable = deepFreeze([
  {
    "level": 1,
    "allowance": 115
  },
  {
    "level": 2,
    "allowance": 125
  },
  {
    "level": 3,
    "allowance": 135
  },
  {
    "level": 4,
    "allowance": 145
  },
  {
    "level": 5,
    "allowance": 165
  },
  {
    "level": 6,
    "allowance": 195
  },
  {
    "level": 7,
    "allowance": 235
  },
  {
    "level": 8,
    "allowance": 285
  },
  {
    "level": 9,
    "allowance": 345
  },
  {
    "level": 10,
    "allowance": 415
  },
  {
    "level": 11,
    "allowance": 495
  },
  {
    "level": 12,
    "allowance": 585
  },
  {
    "level": 13,
    "allowance": 685
  }
]);

export const rankCategoryTable = deepFreeze([
  {
    "rank": "رئيس المترجمين التراجمة",
    "category": 16
  },
  {
    "rank": "رئيس المحللين",
    "category": 16
  },
  {
    "rank": "رئيس المهندسين في  المخبر والصيانة",
    "category": 16
  },
  {
    "rank": "رئيس المهندسين في الإحصائيات",
    "category": 16
  },
  {
    "rank": "رئيس المهندسين في الإعلام الآلي",
    "category": 16
  },
  {
    "rank": "رئيس الوثائقيين أمناء المحفوظات",
    "category": 16
  },
  {
    "rank": "متصرف مستشار",
    "category": 16
  },
  {
    "rank": "المترجم - الترجمان الرئيسي ",
    "category": 14
  },
  {
    "rank": "متصرف رئيسي",
    "category": 14
  },
  {
    "rank": "محلل رئيسي ",
    "category": 14
  },
  {
    "rank": "مهندس رئيسي في  المخبر والصيانة",
    "category": 14
  },
  {
    "rank": "مهندس رئيسي في الإحصائيات",
    "category": 14
  },
  {
    "rank": "مهندس رئيسي في الإعلام الآلي",
    "category": 14
  },
  {
    "rank": "وثائقي أمين المحفوظات رئيسي",
    "category": 14
  },
  {
    "rank": "المترجم الترجمان المتخصص",
    "category": 13
  },
  {
    "rank": "متصرف محلل",
    "category": 13
  },
  {
    "rank": "وثائقي أمين محفوظات محلل",
    "category": 13
  },
  {
    "rank": "مهندس الدولة في الإحصائيات",
    "category": 13
  },
  {
    "rank": "مهندس الدولة في الإعلام الآلي",
    "category": 13
  },
  {
    "rank": "مهندس الدولة في  المخبر والصيانة",
    "category": 13
  },
  {
    "rank": "المترجم - الترجمان ",
    "category": 12
  },
  {
    "rank": "متصرف",
    "category": 12
  },
  {
    "rank": "محلل إقتصادي",
    "category": 12
  },
  {
    "rank": "مساعد مهندس مستوى 2 في المخبر والصيانة ",
    "category": 12
  },
  {
    "rank": "مساعد مهندس مستوى 2 في الإحصائيات ",
    "category": 12
  },
  {
    "rank": "مساعد مهندس مستوى 2 في الإعلام الآلي",
    "category": 12
  },
  {
    "rank": "وثائقي أمين المحفوظات",
    "category": 12
  },
  {
    "rank": "مساعد وثائقي أمين محفوظات رئيسي",
    "category": 11
  },
  {
    "rank": "مساعد متصرف",
    "category": 11
  },
  {
    "rank": "مهندس التطبيقي في  المخبر والصيانة ",
    "category": 11
  },
  {
    "rank": "مساعد مهندس مستوى 1 في المخبر والصيانة ",
    "category": 11
  },
  {
    "rank": "مهندس التطبيقي في الإحصائيات",
    "category": 11
  },
  {
    "rank": "مساعد مهندس مستوى 1 في الإحصائيات ",
    "category": 11
  },
  {
    "rank": "مهندس التطبيقي في الإعلام الآلي",
    "category": 11
  },
  {
    "rank": "مساعد مهندس مستوى 1 في الإعلام الآلي",
    "category": 11
  },
  {
    "rank": "تقني سامي في  المخبر والصيانة",
    "category": 10
  },
  {
    "rank": "تقني سامي في الإحصائيات",
    "category": 10
  },
  {
    "rank": "تقني سامي في الإعلام الآلي",
    "category": 10
  },
  {
    "rank": "كاتب مديرية رئيسي",
    "category": 10
  },
  {
    "rank": "محاسب إداري رئيسي",
    "category": 10
  },
  {
    "rank": "مساعد وثائقي أمين محفوظات",
    "category": 10
  },
  {
    "rank": "ملحق رئيسي للإدارة",
    "category": 10
  },
  {
    "rank": "ملحق الإدارة",
    "category": 9
  },
  {
    "rank": "تقني في  المخبر والصيانة",
    "category": 8
  },
  {
    "rank": "تقني في الإحصائيات",
    "category": 8
  },
  {
    "rank": "تقني في الإعلام الآلي",
    "category": 8
  },
  {
    "rank": "عون إدارة رئيسي",
    "category": 8
  },
  {
    "rank": "كاتب مديرية",
    "category": 8
  },
  {
    "rank": "محاسب إداري",
    "category": 8
  },
  {
    "rank": "معاون تقني",
    "category": 8
  },
  {
    "rank": "عون إدارة",
    "category": 7
  },
  {
    "rank": "عون تقني في الوثائق والمحفوظات",
    "category": 7
  },
  {
    "rank": "معاون تقني في  المخبر والصيانة",
    "category": 7
  },
  {
    "rank": "معاون تقني في الإحصائيات",
    "category": 7
  },
  {
    "rank": "معاون تقني في الإعلام الآلي",
    "category": 7
  },
  {
    "rank": "كاتب",
    "category": 6
  },
  {
    "rank": "عون تقني في  المخبر و الصيانة",
    "category": 5
  },
  {
    "rank": "عون تقني في الإحصائيات",
    "category": 5
  },
  {
    "rank": "عون تقني في الإعلام الآلي",
    "category": 5
  },
  {
    "rank": "عون حفظ البيانات",
    "category": 5
  },
  {
    "rank": "عون مكتب",
    "category": 5
  },
  {
    "rank": "مساعد محاسب إداري",
    "category": 5
  },
  {
    "rank": "رئيس المهندسين في الطاقة والمناجم",
    "category": 16
  },
  {
    "rank": "مهندس رئيسي في الطاقة والمناجم",
    "category": 14
  },
  {
    "rank": "مهندس دولة في الطاقة والمناجم ",
    "category": 13
  },
  {
    "rank": "مساعد مهندس مستوى 2 في الطاقة والمناجم ",
    "category": 12
  },
  {
    "rank": "مهندس تطبيقي في الطاقة والمناجم",
    "category": 11
  },
  {
    "rank": "مساعد مهندس مستوى 1 في الطاقة والمناجم ",
    "category": 11
  },
  {
    "rank": "تقني سامي في الطاقة والمناجم",
    "category": 10
  },
  {
    "rank": "تقني في الطاقة والمناجم",
    "category": 8
  },
  {
    "rank": "عامل مهنـــــي خارج الصنف",
    "category": 6
  },
  {
    "rank": "عامل مهني من الصنف الأول",
    "category": 5
  },
  {
    "rank": "سائق السيارات من الصنف الأول",
    "category": 3
  },
  {
    "rank": "عامل مهني من الصنف الثاني ",
    "category": 3
  },
  {
    "rank": "حاجب رئيسي",
    "category": 2
  },
  {
    "rank": "سائق السيارات من الصنف الثاني",
    "category": 2
  },
  {
    "rank": "حاجب ",
    "category": 1
  },
  {
    "rank": "عامل مهني من الصنف الثالث",
    "category": 1
  },
  {
    "rank": "عامل مهني من المستوى الرابع",
    "category": 7
  },
  {
    "rank": "عون الوقاية من المستوى الثاني",
    "category": 7
  },
  {
    "rank": "عامل مهني من المستوى الثالث",
    "category": 5
  },
  {
    "rank": "عون الخدمة من المستوى الثالث",
    "category": 5
  },
  {
    "rank": "عون الوقاية من المستوى الأول",
    "category": 5
  },
  {
    "rank": "سائق السيارة من المستوى الثالث ورئيس حظيرة",
    "category": 4
  },
  {
    "rank": "سائق السيارة من المستوى الثاني",
    "category": 3
  },
  {
    "rank": "عامل مهني من المستوى الثاني",
    "category": 3
  },
  {
    "rank": "عون خدمة من المستوى الثاني",
    "category": 3
  },
  {
    "rank": "سائق السيارة من المستوى الأول",
    "category": 2
  },
  {
    "rank": "حارس",
    "category": 1
  },
  {
    "rank": "عامل مهني من المستوى ",
    "category": 1
  },
  {
    "rank": "عون الخدمة من المستوى الأول",
    "category": 1
  }
]);

export const seniorFunctionCategoryTable = deepFreeze([
  {
    "function": "الامين الدئم للمجلس الاعلى للمجاهدين وذوي حقوق الشهداء",
    "category": "و/1"
  },
  {
    "function": "الامين العام للمجلس الإسلامي الأعلى",
    "category": "هـ/1"
  },
  {
    "function": "الامين العام للمجلس الدستوري",
    "category": "هـ/1"
  },
  {
    "function": "الامين العام للمعهد الوطني للدراسات الاستراتجية الشاملة",
    "category": "هـ/2"
  },
  {
    "function": "الأمين العام للولاية",
    "category": "ب/2"
  },
  {
    "function": "السفير",
    "category": "د/2"
  },
  {
    "function": "العون القضائي للخزينة",
    "category": "ب/1"
  },
  {
    "function": "المدير العام للأرشيف الوطني ",
    "category": "هـ/1"
  },
  {
    "function": "المدير العام للامن الوطني",
    "category": "و/2"
  },
  {
    "function": "المدير العام للجمارك",
    "category": "هـ/1"
  },
  {
    "function": "المدير العام للحماية المدنية",
    "category": "هـ/1"
  },
  {
    "function": "المدير العام للديوان الوطني للإحصائيات",
    "category": "هـ/1"
  },
  {
    "function": "المدير العام للوظيفة العمومية",
    "category": "هـ/1"
  },
  {
    "function": "المدير المركزي للخزينة",
    "category": "هـ/2"
  },
  {
    "function": "المندوب لأشغال الري",
    "category": "و/1"
  },
  {
    "function": "المندوب للأشغال الكبرى",
    "category": "و/1"
  },
  {
    "function": "المندوب للاصلاح الإقتصادي",
    "category": "و/1"
  },
  {
    "function": "المندوب للبناء",
    "category": "و/1"
  },
  {
    "function": "المندوب للتخطيط",
    "category": "و/1"
  },
  {
    "function": "المندوب للرياضة",
    "category": "و/1"
  },
  {
    "function": "المندوب للمناجم",
    "category": "و/1"
  },
  {
    "function": "الناظر العام لمجلس المحاسبة",
    "category": "ج/2"
  },
  {
    "function": "الوالي",
    "category": "د/2"
  },
  {
    "function": "أمين المجلس الأعلى للامن",
    "category": "و/2"
  },
  {
    "function": "رئيس المفتشية العامة للمالية",
    "category": "د/1"
  },
  {
    "function": "رئيس دراسات ",
    "category": "أ/2"
  },
  {
    "function": "رئيس دراسات في الإدارة المركزية",
    "category": "أ/2"
  },
  {
    "function": "رئيس ديوان الوزير",
    "category": "د/1"
  },
  {
    "function": "رئيس ديوان في الولاية",
    "category": "أ/2"
  },
  {
    "function": "رئيس ديوان لدى رئيس الحكومة",
    "category": "و/1"
  },
  {
    "function": "رئيس غرفة في مجلس المحاسبة",
    "category": "ج/1"
  },
  {
    "function": "رئيس قسم أو مسؤول المصلحة الخارجية للدولة",
    "category": "ب/1"
  },
  {
    "function": "رئيس قسم بالمعهد الوطني للدراسات الاستراتجية الشاملة",
    "category": "هـ/2"
  },
  {
    "function": "رئيس قسم في الإدارة المركزية",
    "category": "ج/1"
  },
  {
    "function": "رئيس مجلس المحاسبة",
    "category": "و/2"
  },
  {
    "function": "عميد مجلس مصنف الاستحقاق الوطني",
    "category": "و/1"
  },
  {
    "function": "قنصل",
    "category": "أ/1"
  },
  {
    "function": "قنصل عام ",
    "category": "أ/2"
  },
  {
    "function": "للبيان",
    "category": "ز"
  },
  {
    "function": "مدير إدارة الوسائل لدى رئيس الحكومة",
    "category": "د/1"
  },
  {
    "function": "مدير الدراسات في الإدارة المركزية",
    "category": "ب/2"
  },
  {
    "function": "مدير الدراسات لدى رئيس الحكومة",
    "category": "د/1"
  },
  {
    "function": "مدير الدراسات و البحث بالمجلس الدستوري",
    "category": "د/1"
  },
  {
    "function": "مدير جامعة ",
    "category": "ج/2"
  },
  {
    "function": "مدير ديوان الوزير",
    "category": "هـ/2"
  },
  {
    "function": "مدير ديوان لدى رئيس الحكومة",
    "category": "و/1"
  },
  {
    "function": "مدير عام في وزارة الاقتصاد",
    "category": "هـ/1"
  },
  {
    "function": "مدير في الإدارة المركزية",
    "category": "ب/2"
  },
  {
    "function": "مدير في المجلس الدستوري",
    "category": "ب/2"
  },
  {
    "function": "مدير لدى رئيس الحكومة",
    "category": "ج/1"
  },
  {
    "function": "مسؤول المعهد الوطني للدراسات الاستراتجية الشاملة",
    "category": "و/1"
  },
  {
    "function": "مسؤول مجلس مصنف الاستحقاق الوطني",
    "category": "د/1"
  },
  {
    "function": "مفتش بالإدارة المركزية",
    "category": "ب/2"
  },
  {
    "function": "مفتش عام في الولاية",
    "category": "أ/2"
  },
  {
    "function": "مفتش عام في وزارة",
    "category": "ج/2"
  },
  {
    "function": "مفتش عام للعمل",
    "category": "هـ/1"
  },
  {
    "function": "مكلف بالدراسات والتلخيص",
    "category": "ب/2"
  },
  {
    "function": "مكلف بالدراسات والتلخيص لدى رئيس الحكومة",
    "category": "ج/1"
  },
  {
    "function": "مكلف بمهمة لدى رئيس الحكومة",
    "category": "هـ/2"
  },
  {
    "function": "نائب رئيس مجلس المحاسبة",
    "category": "د/1"
  },
  {
    "function": "نائب مدير في الإدارة المركزية",
    "category": "أ/2"
  },
  {
    "function": "نائب مدير لدى رئيس الحكومة",
    "category": "ب/1"
  }
]);

export const careerReferenceSources = deepFreeze({
  "gradeIndexTable": {
    "table": "Tableau2",
    "sheet": "liste_déroulante",
    "range": "A1:P25"
  },
  "seniorityIndexTable": {
    "table": "Tableau7",
    "sheet": "liste_déroulante",
    "range": "A54:N67"
  },
  "seniorPositionAllowanceTable": {
    "table": "Tableau13",
    "sheet": "liste_déroulante",
    "range": "R1:S14"
  },
  "rankCategoryTable": {
    "sheet": "liste_déroulante",
    "range": "AB1:AC92"
  },
  "seniorFunctionCategoryTable": {
    "sheet": "liste_déroulante",
    "range": "AD1:AE63"
  },
  "employeeSequenceReference": "bas_don_eta_siv[N] (reference only; employee values are not included)"
});

export const careerFormulaMetadata = deepFreeze({
  "civilStatus": {
    "internalCode": {
      "sheet": "الحالة المدنية",
      "cell": "B24",
      "formula": "_xlfn.CONCAT((YEAR(B10)),MAX(bas_don_eta_siv[N])+1,\"\")",
      "references": "bas_don_eta_siv[N]"
    }
  },
  "current": {
    "internalCode": {
      "sheet": "الوضعية الادارية الحالية",
      "cell": "B2",
      "formula": "'الحالة المدنية'!B24",
      "behavior": "Inherit verified context only."
    },
    "gradeCategory": {
      "sheet": "الوضعية الادارية الحالية",
      "cell": "B20",
      "formula": "_xlfn.XLOOKUP(B14,liste_déroulante!AB:AB,liste_déroulante!AC:AC,1,0)",
      "behavior": "XLOOKUP default value 1; exact match mode."
    },
    "gradeIndex": {
      "sheet": "الوضعية الادارية الحالية",
      "cell": "B24",
      "formula": "LOOKUP(B20,Tableau2[الصنف],Tableau2[الرقم الاستدلالي الأدنى])+INDEX(Tableau2[[0]:[12]],MATCH(B20,Tableau2[الصنف],0),MATCH(B22,Tableau2[[#Headers],[0]:[12]],0))",
      "behavior": "Approximate LOOKUP followed by exact row and header MATCH."
    },
    "indexAllowance": {
      "sheet": "الوضعية الادارية الحالية",
      "cell": "F32",
      "formula": "_xlfn.XLOOKUP(B32,Tableau13[المستوي],Tableau13[الزيادة الاستدلالية],1,0)",
      "behavior": "XLOOKUP default value 1; exact match mode."
    },
    "seniorFunctionCategory": {
      "sheet": "الوضعية الادارية الحالية",
      "cell": "B43",
      "formula": "LOOKUP(B35,liste_déroulante!$AD$2:$AD$63,liste_déroulante!$AE$2:$AE$63)",
      "behavior": "Approximate LOOKUP against source-order AD vector, which is unsorted."
    },
    "seniorFunctionIndex": {
      "sheet": "الوضعية الادارية الحالية",
      "cell": "F45",
      "formula": "INDEX(Tableau7[[0]:[(24) سنة]],MATCH(B43,Tableau7[الصنف],0),MATCH(B45,Tableau7[[#Headers],[0]:[(24) سنة]],0))",
      "behavior": "Exact row and exact header MATCH."
    }
  },
  "initial": {
    "internalCode": {
      "sheet": "الوضعية الادارية عند اول توظيف",
      "cell": "B2",
      "formula": "'الحالة المدنية'!B24",
      "behavior": "Inherit verified context only."
    },
    "category": {
      "sheet": "الوضعية الادارية عند اول توظيف",
      "cell": "B22",
      "formula": "LOOKUP(B14,liste_déroulante!$AD$2:$AD$63,liste_déroulante!$AE$2:$AE$63)",
      "behavior": "Approximate LOOKUP against source-order AD vector, which is unsorted."
    },
    "seniorFunctionIndex": {
      "sheet": "الوضعية الادارية عند اول توظيف",
      "cell": "F24",
      "formula": "INDEX(Tableau7[[0]:[(24) سنة]],MATCH(B22,Tableau7[الصنف],0),MATCH(B24,Tableau7[[#Headers],[0]:[(24) سنة]],0))",
      "behavior": "Exact row and exact header MATCH."
    }
  }
});

export const careerWorkbookFormulaInventory = deepFreeze({
  "civilStatus": [
    {
      "cell": "C2",
      "formula": "IF(B2=\"\",\"\",\"p\")"
    },
    {
      "cell": "G2",
      "formula": "IF(F2=\"\",\"\",\"p\")"
    },
    {
      "cell": "C4",
      "formula": "IF(B4=\"\",\"\",\"p\")"
    },
    {
      "cell": "G4",
      "formula": "IF(F4=\"\",\"\",\"p\")"
    },
    {
      "cell": "C6",
      "formula": "IF(B6=\"\",\"\",\"p\")"
    },
    {
      "cell": "G6",
      "formula": "IF(F6=\"\",\"\",\"p\")"
    },
    {
      "cell": "C8",
      "formula": "IF(B8=\"\",\"\",\"p\")"
    },
    {
      "cell": "G8",
      "formula": "IF(F8=\"\",\"\",\"p\")"
    },
    {
      "cell": "C10",
      "formula": "IF(B10=\"\",\"\",\"p\")"
    },
    {
      "cell": "G10",
      "formula": "IF(F10=\"\",\"\",\"p\")"
    },
    {
      "cell": "C12",
      "formula": "IF(B12=\"\",\"\",\"p\")"
    },
    {
      "cell": "G12",
      "formula": "IF(F12=\"\",\"\",\"p\")"
    },
    {
      "cell": "C14",
      "formula": "IF(B14=\"\",\"\",\"p\")"
    },
    {
      "cell": "G14",
      "formula": "IF(F14=\"\",\"\",\"p\")"
    },
    {
      "cell": "C16",
      "formula": "IF(B16=\"\",\"\",\"p\")"
    },
    {
      "cell": "G16",
      "formula": "IF(F16=\"\",\"\",\"p\")"
    },
    {
      "cell": "C18",
      "formula": "IF(B18=\"\",\"\",\"p\")"
    },
    {
      "cell": "C20",
      "formula": "IF(B20=\"\",\"\",\"p\")"
    },
    {
      "cell": "G20",
      "formula": "IF(F20=\"\",\"\",\"p\")"
    },
    {
      "cell": "C22",
      "formula": "IF(B22=\"\",\"\",\"p\")"
    },
    {
      "cell": "G22",
      "formula": "IF(F22=\"\",\"\",\"p\")"
    },
    {
      "cell": "B24",
      "formula": "_xlfn.CONCAT((YEAR(B10)),MAX(bas_don_eta_siv[N])+1,\"\")"
    },
    {
      "cell": "C24",
      "formula": "IF(B24=\"\",\"\",\"p\")"
    },
    {
      "cell": "G24",
      "formula": "IF(F24=\"\",\"\",\"p\")"
    },
    {
      "cell": "G26",
      "formula": "IF(F26=\"\",\"\",\"p\")"
    },
    {
      "cell": "G27",
      "formula": "COUNTIF(G2:G26,\"p\")=12"
    },
    {
      "cell": "G28",
      "formula": "COUNTIF(C2:C24,\"p\")=12"
    },
    {
      "cell": "G29",
      "formula": "COUNTIF(G27:G28,\"vrai\")=2"
    }
  ],
  "current": [
    {
      "cell": "B2",
      "formula": "'الحالة المدنية'!B24"
    },
    {
      "cell": "C2",
      "formula": "IF(B2=\"\",\"\",\"p\")"
    },
    {
      "cell": "C4",
      "formula": "IF(B4=\"\",\"\",\"p\")"
    },
    {
      "cell": "G4",
      "formula": "IF(F4=\"\",\"\",\"p\")"
    },
    {
      "cell": "C6",
      "formula": "IF(B6=\"\",\"\",\"p\")"
    },
    {
      "cell": "C8",
      "formula": "IF(B8=\"\",\"\",\"p\")"
    },
    {
      "cell": "G8",
      "formula": "IF(F8=\"\",\"\",\"p\")"
    },
    {
      "cell": "C10",
      "formula": "IF(B10=\"\",\"\",\"p\")"
    },
    {
      "cell": "G10",
      "formula": "IF(F10=\"\",\"\",\"p\")"
    },
    {
      "cell": "C12",
      "formula": "IF(B12=\"\",\"\",\"p\")"
    },
    {
      "cell": "G12",
      "formula": "IF(F12=\"\",\"\",\"p\")"
    },
    {
      "cell": "C14",
      "formula": "IF(B14=\"\",\"\",\"p\")"
    },
    {
      "cell": "G14",
      "formula": "IF(F14=\"\",\"\",\"p\")"
    },
    {
      "cell": "C16",
      "formula": "IF(B16=\"\",\"\",\"p\")"
    },
    {
      "cell": "G16",
      "formula": "IF(F16=\"\",\"\",\"p\")"
    },
    {
      "cell": "C18",
      "formula": "IF(B18=\"\",\"\",\"p\")"
    },
    {
      "cell": "G18",
      "formula": "IF(F18=\"\",\"\",\"p\")"
    },
    {
      "cell": "B20",
      "formula": "_xlfn.XLOOKUP(B14,liste_déroulante!AB:AB,liste_déroulante!AC:AC,1,0)"
    },
    {
      "cell": "C20",
      "formula": "IF(B20=\"\",\"\",\"p\")"
    },
    {
      "cell": "C22",
      "formula": "IF(B22=\"\",\"\",\"p\")"
    },
    {
      "cell": "G22",
      "formula": "IF(F22=\"\",\"\",\"p\")"
    },
    {
      "cell": "B24",
      "formula": "LOOKUP(B20,Tableau2[الصنف],Tableau2[الرقم الاستدلالي الأدنى])+INDEX(Tableau2[[0]:[12]],MATCH(B20,Tableau2[الصنف],0),MATCH(B22,Tableau2[[#Headers],[0]:[12]],0))"
    },
    {
      "cell": "C24",
      "formula": "IF(B24=\"\",\"\",\"p\")"
    },
    {
      "cell": "C26",
      "formula": "IF(B26=\"\",\"\",\"p\")"
    },
    {
      "cell": "G26",
      "formula": "IF(F26=\"\",\"\",\"p\")"
    },
    {
      "cell": "C28",
      "formula": "IF(B28=\"\",\"\",\"p\")"
    },
    {
      "cell": "G28",
      "formula": "IF(F28=\"\",\"\",\"p\")"
    },
    {
      "cell": "C30",
      "formula": "IF(B30=\"\",\"\",\"p\")"
    },
    {
      "cell": "G30",
      "formula": "IF(F30=\"\",\"\",\"p\")"
    },
    {
      "cell": "C32",
      "formula": "IF(B32=\"\",\"\",\"p\")"
    },
    {
      "cell": "F32",
      "formula": "_xlfn.XLOOKUP(B32,Tableau13[المستوي],Tableau13[الزيادة الاستدلالية],1,0)"
    },
    {
      "cell": "G32",
      "formula": "IF(F32=\"\",\"\",\"p\")"
    },
    {
      "cell": "C35",
      "formula": "IF(B35=\"\",\"\",\"p\")"
    },
    {
      "cell": "G35",
      "formula": "IF(F35=\"\",\"\",\"p\")"
    },
    {
      "cell": "C37",
      "formula": "IF(B37=\"\",\"\",\"p\")"
    },
    {
      "cell": "G37",
      "formula": "IF(F37=\"\",\"\",\"p\")"
    },
    {
      "cell": "C39",
      "formula": "IF(B39=\"\",\"\",\"p\")"
    },
    {
      "cell": "G39",
      "formula": "IF(F39=\"\",\"\",\"p\")"
    },
    {
      "cell": "C41",
      "formula": "IF(B41=\"\",\"\",\"p\")"
    },
    {
      "cell": "G41",
      "formula": "IF(F41=\"\",\"\",\"p\")"
    },
    {
      "cell": "B43",
      "formula": "LOOKUP(B35,liste_déroulante!$AD$2:$AD$63,liste_déroulante!$AE$2:$AE$63)"
    },
    {
      "cell": "C43",
      "formula": "IF(B43=\"\",\"\",\"p\")"
    },
    {
      "cell": "C45",
      "formula": "IF(B45=\"\",\"\",\"p\")"
    },
    {
      "cell": "F45",
      "formula": "INDEX(Tableau7[[0]:[(24) سنة]],MATCH(B43,Tableau7[الصنف],0),MATCH(B45,Tableau7[[#Headers],[0]:[(24) سنة]],0))"
    },
    {
      "cell": "G45",
      "formula": "IF(F45=\"\",\"\",\"p\")"
    },
    {
      "cell": "G46",
      "formula": "COUNTIF(G4:G45,\"p\")=17"
    },
    {
      "cell": "G47",
      "formula": "COUNTIF(C2:C45,\"p\")=22"
    },
    {
      "cell": "G48",
      "formula": "COUNTIF(G46:G47,\"vrai\")=2"
    }
  ],
  "initial": [
    {
      "cell": "B2",
      "formula": "'الحالة المدنية'!B24"
    },
    {
      "cell": "C2",
      "formula": "IF(B2=\"\",\"\",\"p\")"
    },
    {
      "cell": "C4",
      "formula": "IF(B4=\"\",\"\",\"p\")"
    },
    {
      "cell": "G4",
      "formula": "IF(F4=\"\",\"\",\"p\")"
    },
    {
      "cell": "C6",
      "formula": "IF(B6=\"\",\"\",\"p\")"
    },
    {
      "cell": "C8",
      "formula": "IF(B8=\"\",\"\",\"p\")"
    },
    {
      "cell": "G8",
      "formula": "IF(F8=\"\",\"\",\"p\")"
    },
    {
      "cell": "C10",
      "formula": "IF(B10=\"\",\"\",\"p\")"
    },
    {
      "cell": "G10",
      "formula": "IF(F10=\"\",\"\",\"p\")"
    },
    {
      "cell": "C12",
      "formula": "IF(B12=\"\",\"\",\"p\")"
    },
    {
      "cell": "G12",
      "formula": "IF(F12=\"\",\"\",\"p\")"
    },
    {
      "cell": "C14",
      "formula": "IF(B14=\"\",\"\",\"p\")"
    },
    {
      "cell": "G14",
      "formula": "IF(F14=\"\",\"\",\"p\")"
    },
    {
      "cell": "C16",
      "formula": "IF(B16=\"\",\"\",\"p\")"
    },
    {
      "cell": "G16",
      "formula": "IF(F16=\"\",\"\",\"p\")"
    },
    {
      "cell": "C18",
      "formula": "IF(B18=\"\",\"\",\"p\")"
    },
    {
      "cell": "G18",
      "formula": "IF(F18=\"\",\"\",\"p\")"
    },
    {
      "cell": "C20",
      "formula": "IF(B20=\"\",\"\",\"p\")"
    },
    {
      "cell": "G20",
      "formula": "IF(F20=\"\",\"\",\"p\")"
    },
    {
      "cell": "B22",
      "formula": "LOOKUP(B14,liste_déroulante!$AD$2:$AD$63,liste_déroulante!$AE$2:$AE$63)"
    },
    {
      "cell": "C22",
      "formula": "IF(B22=\"\",\"\",\"p\")"
    },
    {
      "cell": "C24",
      "formula": "IF(B24=\"\",\"\",\"p\")"
    },
    {
      "cell": "F24",
      "formula": "INDEX(Tableau7[[0]:[(24) سنة]],MATCH(B22,Tableau7[الصنف],0),MATCH(B24,Tableau7[[#Headers],[0]:[(24) سنة]],0))"
    },
    {
      "cell": "G24",
      "formula": "IF(F24=\"\",\"\",\"p\")"
    },
    {
      "cell": "G25",
      "formula": "COUNTIF(G4:G24,\"p\")=9"
    },
    {
      "cell": "G26",
      "formula": "COUNTIF(C2:C24,\"p\")=12"
    },
    {
      "cell": "G27",
      "formula": "COUNTIF(G25:G26,\"vrai\")=2"
    }
  ]
});
