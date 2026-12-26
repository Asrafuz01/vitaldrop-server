import 'dotenv/config';
import { connectDatabase } from '../config/db.js';
import { initAuth, getAuth } from '../modules/auth/auth.js';
import { UserModel } from '../modules/users/user.model.js';
import type { BloodGroup } from '../modules/users/user.model.js';
import { DonationRequestModel } from '../modules/requests/request.model.js';
import type { DonationStatus } from '../modules/requests/request.model.js';
import { FundingModel } from '../modules/funding/funding.model.js';
import {
  BD_DISTRICTS,
  BLOOD_GROUPS,
  getUpazilasByDistrictName,
} from '../data/bd-geo.js';

const AVATAR_COLORS = [
  'c81e3a',
  '9f1239',
  'be123c',
  '881337',
  '0f172a',
  '1e293b',
  '334155',
  '475569',
];

const FIRST_NAMES = [
  'Arif', 'Rakib', 'Nusrat', 'Farhana', 'Tanvir', 'Mehedi', 'Sadia', 'Imran',
  'Tania', 'Sabbir', 'Sharmin', 'Nayeem', 'Mithila', 'Ashik', 'Sumaiya', 'Mahmud',
  'Priya', 'Shakib', 'Rina', 'Hasan', 'Jannat', 'Kamrul', 'Laboni', 'Tariq',
  'Anika', 'Rashed', 'Nabila', 'Faisal', 'Mim', 'Sohel', 'Tasnim', 'Rubel',
  'Lamia', 'Saiful', 'Israt', 'Mamun', 'Faria', 'Jewel', 'Tasmia', 'Rezaul',
  'Puja', 'Habib', 'Rupa', 'Mizan', 'Nadia', 'Biplob', 'Sinthia', 'Sumon',
  'Shila', 'Parvez', 'Khadija', 'Masud', 'Brishti', 'Ripon', 'Ayesha', 'Touhid',
  'Fatema', 'Nazmul', 'Saima', 'Belal',
];

const LAST_NAMES = [
  'Rahman', 'Hossain', 'Ahmed', 'Islam', 'Khan', 'Akter', 'Chowdhury', 'Hasan',
  'Begum', 'Siddiqi', 'Karim', 'Mahmud', 'Alam', 'Sarker', 'Uddin', 'Mia',
  'Haque', 'Bhuiyan', 'Talukder', 'Khatun', 'Sikder', 'Mandal', 'Sultana', 'Barua',
  'Biswas', 'Mazumder', 'Faruk', 'Kabir', 'Mollah', 'Patwary',
];

function makeAvatar(name: string, idx: number) {
  const color = AVATAR_COLORS[idx % AVATAR_COLORS.length];
  return `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=${color}&textColor=ffffff`;
}

function assertValidGeo(district: string, upazila: string) {
  const upazilas = getUpazilasByDistrictName(district);
  if (!upazilas.some((u) => u.name === upazila)) {
    throw new Error(`Invalid BD geo pair in seed: district="${district}", upazila="${upazila}"`);
  }
}

interface AccountInput {
  name: string;
  email: string;
  password: string;
  bloodGroup: BloodGroup;
  district: string;
  upazila: string;
  role: 'admin' | 'volunteer' | 'donor';
  avatar: string;
  status?: 'active' | 'blocked';
}

type ExistingUserLean = {
  _id: unknown;
  email: string;
  name: string;
  role: 'admin' | 'volunteer' | 'donor';
  status: 'active' | 'blocked';
  bloodGroup: BloodGroup;
  district: string;
  upazila: string;
  avatar: string;
};

async function ensureAccount(
  params: AccountInput,
  existingByEmail: Map<string, ExistingUserLean>,
  forceSync = true,
) {
  assertValidGeo(params.district, params.upazila);
  const emailKey = params.email.toLowerCase();
  const desiredStatus = params.status || 'active';
  const existing = existingByEmail.get(emailKey);

  if (!existing) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await getAuth().api.signUpEmail({
          body: {
            name: params.name,
            email: emailKey,
            password: params.password,
            bloodGroup: params.bloodGroup,
            district: params.district,
            upazila: params.upazila,
            image: params.avatar,
          },
        });
        break;
      } catch (err) {
        if (attempt === 2) throw err;
        await new Promise((r) => setTimeout(r, 350));
      }
    }
    const created = await UserModel.findOneAndUpdate(
      { email: emailKey },
      {
        $set: {
          role: params.role,
          status: desiredStatus,
          avatar: params.avatar,
          bloodGroup: params.bloodGroup,
          district: params.district,
          upazila: params.upazila,
        },
      },
      { new: true },
    ).lean<ExistingUserLean>();

    if (created) existingByEmail.set(emailKey, created);
    return { user: created!, created: true };
  }

  const needsUpdate =
    forceSync &&
    (existing.role !== params.role ||
      existing.status !== desiredStatus ||
      existing.avatar !== params.avatar ||
      existing.bloodGroup !== params.bloodGroup ||
      existing.district !== params.district ||
      existing.upazila !== params.upazila);

  if (needsUpdate) {
    const updated = await UserModel.findOneAndUpdate(
      { email: emailKey },
      {
        $set: {
          role: params.role,
          status: desiredStatus,
          avatar: params.avatar,
          bloodGroup: params.bloodGroup,
          district: params.district,
          upazila: params.upazila,
        },
      },
      { new: true },
    ).lean<ExistingUserLean>();
    if (updated) existingByEmail.set(emailKey, updated);
    return { user: updated!, created: false };
  }

  return { user: existing, created: false };
}

async function runInBatches<T>(
  items: T[],
  batchSize: number,
  fn: (item: T, idx: number) => Promise<void>,
  onBatch?: (done: number, total: number) => void,
) {
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    await Promise.all(slice.map((item, j) => fn(item, i + j)));
    if (onBatch) onBatch(Math.min(i + batchSize, items.length), items.length);
  }
}

async function seed() {
  console.log('Seeding VitalDrop database...');
  const { db, client } = await connectDatabase();
  initAuth(db, client);

  const existingDocs = await UserModel.find({})
    .select('email name role status bloodGroup district upazila avatar')
    .lean<ExistingUserLean[]>();
  const existingByEmail = new Map<string, ExistingUserLean>(
    existingDocs.map((u) => [u.email.toLowerCase(), u]),
  );

  // 1. Core demo accounts (ALL districts & upazilas strictly match BD_UPAZILAS)
  const coreAccounts: AccountInput[] = [
    {
      name: 'Dr. Fahmida Khan',
      email: 'admin@vitaldrop.org',
      password: 'Admin123',
      bloodGroup: 'A+',
      district: 'Dhaka',
      upazila: 'Savar',
      role: 'admin',
      avatar: makeAvatar('Fahmida Khan', 0),
    },
    {
      name: 'Tanvir Hasan',
      email: 'volunteer@vitaldrop.org',
      password: 'Volunteer123',
      bloodGroup: 'B+',
      district: 'Chattogram',
      upazila: 'Hathazari',
      role: 'volunteer',
      avatar: makeAvatar('Tanvir Hasan', 4),
    },
    {
      name: 'Arifur Rahman',
      email: 'donor@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'O+',
      district: 'Dhaka',
      upazila: 'Keraniganj',
      role: 'donor',
      avatar: makeAvatar('Arifur Rahman', 1),
    },
    {
      name: 'Tanjila Ahmed',
      email: 'tanjila@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'A+',
      district: 'Dhaka',
      upazila: 'Dhamrai',
      role: 'donor',
      avatar: makeAvatar('Tanjila Ahmed', 2),
    },
    {
      name: 'Sajid Hasan',
      email: 'sajid@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'B+',
      district: 'Dhaka',
      upazila: 'Savar',
      role: 'donor',
      avatar: makeAvatar('Sajid Hasan', 5),
    },
    {
      name: 'Nusrat Jahan',
      email: 'nusrat@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'AB+',
      district: 'Sylhet',
      upazila: 'Sylhet Sadar',
      role: 'donor',
      avatar: makeAvatar('Nusrat Jahan', 0),
    },
    {
      name: 'Rafiqul Islam',
      email: 'rafiq@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'O-',
      district: 'Rajshahi',
      upazila: 'Paba',
      role: 'donor',
      avatar: makeAvatar('Rafiqul Islam', 3),
    },
    {
      name: 'Nabil Rahman',
      email: 'nabil@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'A-',
      district: 'Khulna',
      upazila: 'Dumuria',
      role: 'donor',
      status: 'blocked',
      avatar: makeAvatar('Nabil Rahman', 7),
    },
    // Extra blocked donors so Admin Blocked filter & pagination have realistic rows
    {
      name: 'Kamrul Islam',
      email: 'kamrul.blocked@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'B-',
      district: 'Barishal',
      upazila: 'Bakerganj',
      role: 'donor',
      status: 'blocked',
      avatar: makeAvatar('Kamrul Islam', 6),
    },
    {
      name: 'Mehedi Alam',
      email: 'mehedi.blocked@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'O+',
      district: 'Rangpur',
      upazila: 'Pirgachha',
      role: 'donor',
      status: 'blocked',
      avatar: makeAvatar('Mehedi Alam', 7),
    },
    {
      name: 'Sabina Yasmin',
      email: 'sabina.blocked@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'AB+',
      district: 'Cumilla',
      upazila: 'Laksam',
      role: 'donor',
      status: 'blocked',
      avatar: makeAvatar('Sabina Yasmin', 5),
    },
    {
      name: 'Shafiqul Bari',
      email: 'shafiq.blocked@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'A+',
      district: 'Gazipur',
      upazila: 'Kapasia',
      role: 'donor',
      status: 'blocked',
      avatar: makeAvatar('Shafiqul Bari', 4),
    },
  ];

  const coreResults = await Promise.all(
    coreAccounts.map((acc) => ensureAccount(acc, existingByEmail, true)),
  );
  const admin = coreResults[0].user;
  const volunteer = coreResults[1].user;
  const donor1 = coreResults[2].user;
  const tanjila = coreResults[3].user;
  const sajid = coreResults[4].user;
  const nusrat = coreResults[5].user;
  const rafiq = coreResults[6].user;

  // 2. Nationwide coverage: 1 ACTIVE community donor for EVERY upazila across ALL 64 districts
  const communityAccounts: AccountInput[] = [];
  let idx = 0;
  for (const dist of BD_DISTRICTS) {
    const upazilas = getUpazilasByDistrictName(dist.name);
    for (const up of upazilas) {
      const firstName = FIRST_NAMES[idx % FIRST_NAMES.length];
      const lastName =
        LAST_NAMES[(Math.floor(idx / FIRST_NAMES.length) * 7 + idx * 3) % LAST_NAMES.length];
      const name = `${firstName} ${lastName}`;
      const email = `${firstName.toLowerCase()}.${lastName.toLowerCase()}.${up.id}@vitaldrop.org`;
      const bloodGroup = BLOOD_GROUPS[idx % BLOOD_GROUPS.length];

      communityAccounts.push({
        name,
        email,
        password: 'Donor123',
        bloodGroup,
        district: dist.name,
        upazila: up.name,
        role: 'donor',
        status: 'active',
        avatar: makeAvatar(name, idx),
      });
      idx += 1;
    }
  }

  let newlyCreated = 0;
  await runInBatches(
    communityAccounts,
    8,
    async (acc) => {
      const { created } = await ensureAccount(acc, existingByEmail, false);
      if (created) newlyCreated += 1;
    },
    (done, total) => {
      if (done % 64 === 0 || done === total) {
        console.log(`  Community donors checked: ${done}/${total} (created: ${newlyCreated})`);
      }
    },
  );

  // 3. Repair any legacy invalid metro upazilas on old seeded donation requests
  const legacyUpazilaMap: Array<[string, string, string]> = [
    ['Dhaka', 'Dhanmondi', 'Savar'],
    ['Dhaka', 'Mirpur', 'Dhamrai'],
    ['Dhaka', 'Uttara', 'Nawabganj'],
    ['Chattogram', 'Panchlaish', 'Hathazari'],
    ['Rajshahi', 'Boalia', 'Paba'],
    ['Khulna', 'Khulna Sadar', 'Dumuria'],
  ];
  for (const [district, oldUpazila, newUpazila] of legacyUpazilaMap) {
    assertValidGeo(district, newUpazila);
    await DonationRequestModel.updateMany(
      { recipientDistrict: district, recipientUpazila: oldUpazila },
      { $set: { recipientUpazila: newUpazila } },
    );
  }

  // 4. Rich idempotent donation requests across 24+ districts (all real BD_UPAZILAS)
  const today = new Date();
  const daysAgo = (d: number) => {
    const dt = new Date(today);
    dt.setDate(dt.getDate() - d);
    return dt;
  };
  const dateStr = (offsetDays: number) => {
    const dt = new Date(today);
    dt.setDate(dt.getDate() + offsetDays);
    return dt.toISOString().slice(0, 10);
  };

  interface RequestSeed {
    requester: ExistingUserLean;
    recipientName: string;
    recipientDistrict: string;
    recipientUpazila: string;
    hospitalName: string;
    fullAddress: string;
    bloodGroup: BloodGroup;
    offsetDays: number;
    donationTime: string;
    requestMessage: string;
    status: DonationStatus;
    createdDaysAgo: number;
    pledgedDonor?: ExistingUserLean;
  }

  const requestSeeds: RequestSeed[] = [
    // Dhaka — all 5 real upazilas covered
    {
      requester: donor1,
      recipientName: 'Rahima Begum',
      recipientDistrict: 'Dhaka',
      recipientUpazila: 'Savar',
      hospitalName: 'Dhaka Medical College Hospital',
      fullAddress: 'Zahir Raihan Rd, Ward 4, Dhaka',
      bloodGroup: 'O+',
      offsetDays: 1,
      donationTime: '10:30',
      requestMessage: 'Urgent post-surgery blood transfusion required. Family is ready at the blood bank counter.',
      status: 'pending',
      createdDaysAgo: 0,
    },
    {
      requester: donor1,
      recipientName: 'Sumaiya Akhter',
      recipientDistrict: 'Dhaka',
      recipientUpazila: 'Savar',
      hospitalName: 'Enam Medical College Hospital',
      fullAddress: '9/3 Parboti Nagar, Savar, Dhaka',
      bloodGroup: 'A+',
      offsetDays: 2,
      donationTime: '14:30',
      requestMessage: 'Emergency cesarean procedure scheduled. Kindly contact hospital desk upon arrival.',
      status: 'inprogress',
      createdDaysAgo: 2,
      pledgedDonor: sajid,
    },
    {
      requester: tanjila,
      recipientName: 'Kamal Uddin',
      recipientDistrict: 'Dhaka',
      recipientUpazila: 'Dhamrai',
      hospitalName: 'Dhamrai Upazila Health Complex',
      fullAddress: 'Hospital Road, Dhamrai, Dhaka',
      bloodGroup: 'A-',
      offsetDays: 3,
      donationTime: '11:00',
      requestMessage: 'Cardiac bypass surgery preparation. Two units requested by cardiology team.',
      status: 'pending',
      createdDaysAgo: 3,
    },
    {
      requester: donor1,
      recipientName: 'Farhana Yasmin',
      recipientDistrict: 'Dhaka',
      recipientUpazila: 'Keraniganj',
      hospitalName: 'Keraniganj General Hospital',
      fullAddress: 'Zinzira Bazar Rd, Keraniganj, Dhaka',
      bloodGroup: 'B+',
      offsetDays: 1,
      donationTime: '09:45',
      requestMessage: 'Severe anemia patient admitted in female ward needs one bag of B+ whole blood.',
      status: 'pending',
      createdDaysAgo: 1,
    },
    {
      requester: sajid,
      recipientName: 'Abdul Halim',
      recipientDistrict: 'Dhaka',
      recipientUpazila: 'Dohar',
      hospitalName: 'Dohar Upazila Health Complex',
      fullAddress: 'Joypara Main Rd, Dohar, Dhaka',
      bloodGroup: 'AB+',
      offsetDays: 2,
      donationTime: '15:00',
      requestMessage: 'Accident patient awaiting orthopedic procedure requires backup AB+ donor.',
      status: 'pending',
      createdDaysAgo: 2,
    },
    {
      requester: volunteer,
      recipientName: 'Shamim Hossain',
      recipientDistrict: 'Dhaka',
      recipientUpazila: 'Nawabganj',
      hospitalName: 'Nawabganj Health Complex',
      fullAddress: 'Kolasree Rd, Nawabganj, Dhaka',
      bloodGroup: 'AB-',
      offsetDays: -10,
      donationTime: '15:00',
      requestMessage: 'Dengue platelet recovery case. Request canceled after recovery.',
      status: 'canceled',
      createdDaysAgo: 12,
    },
    {
      requester: admin,
      recipientName: 'Salma Begum',
      recipientDistrict: 'Dhaka',
      recipientUpazila: 'Savar',
      hospitalName: 'Bangabandhu Sheikh Mujib Medical University',
      fullAddress: 'Shahbagh, Dhaka',
      bloodGroup: 'B+',
      offsetDays: -18,
      donationTime: '10:00',
      requestMessage: 'Chemotherapy support completed successfully.',
      status: 'done',
      createdDaysAgo: 20,
      pledgedDonor: donor1,
    },
    // Chattogram & Cox's Bazar
    {
      requester: donor1,
      recipientName: 'Abul Kashem',
      recipientDistrict: 'Chattogram',
      recipientUpazila: 'Hathazari',
      hospitalName: 'Chattogram Medical College Hospital',
      fullAddress: 'K.B. Fazlul Kader Rd, Chattogram',
      bloodGroup: 'O-',
      offsetDays: 0,
      donationTime: '16:00',
      requestMessage: 'Critical accident trauma case requiring O negative packed cells immediately.',
      status: 'pending',
      createdDaysAgo: 1,
    },
    {
      requester: volunteer,
      recipientName: 'Monirul Alam',
      recipientDistrict: 'Chattogram',
      recipientUpazila: 'Patiya',
      hospitalName: 'Patiya General Hospital',
      fullAddress: 'Station Road, Patiya, Chattogram',
      bloodGroup: 'B-',
      offsetDays: 2,
      donationTime: '11:30',
      requestMessage: 'Kidney dialysis patient urgently needs one unit of B- blood.',
      status: 'pending',
      createdDaysAgo: 1,
    },
    {
      requester: volunteer,
      recipientName: 'Rokeya Sultana',
      recipientDistrict: 'Chattogram',
      recipientUpazila: 'Sitakunda',
      hospitalName: 'Sitakunda Health Complex',
      fullAddress: 'Dhaka-Chattogram Highway, Sitakunda',
      bloodGroup: 'A+',
      offsetDays: 3,
      donationTime: '10:15',
      requestMessage: 'Maternity emergency case scheduled for early morning.',
      status: 'inprogress',
      createdDaysAgo: 4,
      pledgedDonor: tanjila,
    },
    {
      requester: volunteer,
      recipientName: 'Jasim Uddin',
      recipientDistrict: "Cox's Bazar",
      recipientUpazila: 'Coxs Bazar Sadar',
      hospitalName: "Cox's Bazar District Sadar Hospital",
      fullAddress: 'Hospital Road, Coxs Bazar',
      bloodGroup: 'O+',
      offsetDays: 1,
      donationTime: '12:00',
      requestMessage: 'Emergency trauma transfusion needed at surgical ward 2.',
      status: 'pending',
      createdDaysAgo: 0,
    },
    // Sylhet Division
    {
      requester: donor1,
      recipientName: 'Nusrat Chowdhury',
      recipientDistrict: 'Sylhet',
      recipientUpazila: 'Sylhet Sadar',
      hospitalName: 'MAG Osmani Medical College Hospital',
      fullAddress: 'Medical Road, Kajolshah, Sylhet',
      bloodGroup: 'B+',
      offsetDays: -3,
      donationTime: '09:00',
      requestMessage: 'Regular thalassemia transfusion support successfully coordinated.',
      status: 'done',
      createdDaysAgo: 5,
      pledgedDonor: nusrat,
    },
    {
      requester: nusrat,
      recipientName: 'Mizanur Rahman',
      recipientDistrict: 'Sylhet',
      recipientUpazila: 'Golapganj',
      hospitalName: 'Golapganj Upazila Health Complex',
      fullAddress: 'Sylhet-Zakiganj Rd, Golapganj',
      bloodGroup: 'A-',
      offsetDays: 2,
      donationTime: '10:45',
      requestMessage: 'Urgent gallbladder operation backup blood unit needed.',
      status: 'pending',
      createdDaysAgo: 2,
    },
    {
      requester: nusrat,
      recipientName: 'Sufia Begum',
      recipientDistrict: 'Moulvibazar',
      recipientUpazila: 'Sreemangal',
      hospitalName: 'Sreemangal Upazila Health Complex',
      fullAddress: 'College Road, Sreemangal',
      bloodGroup: 'O+',
      offsetDays: 4,
      donationTime: '13:00',
      requestMessage: 'Postpartum recovery transfusion request by attending doctor.',
      status: 'pending',
      createdDaysAgo: 3,
    },
    {
      requester: nusrat,
      recipientName: 'Fazlul Karim',
      recipientDistrict: 'Habiganj',
      recipientUpazila: 'Habiganj Sadar',
      hospitalName: 'Habiganj Modern Sadar Hospital',
      fullAddress: 'Hospital Road, Habiganj',
      bloodGroup: 'AB+',
      offsetDays: -6,
      donationTime: '11:15',
      requestMessage: 'Completed transfusion for gastrointestinal bleeding recovery.',
      status: 'done',
      createdDaysAgo: 8,
      pledgedDonor: rafiq,
    },
    // Rajshahi Division
    {
      requester: nusrat,
      recipientName: 'Ayesha Siddiqua',
      recipientDistrict: 'Rajshahi',
      recipientUpazila: 'Paba',
      hospitalName: 'Rajshahi Medical College Hospital',
      fullAddress: 'Laxmipur Rd, Rajshahi',
      bloodGroup: 'AB+',
      offsetDays: 1,
      donationTime: '13:15',
      requestMessage: 'Anemia treatment requiring fresh whole blood donation.',
      status: 'pending',
      createdDaysAgo: 4,
    },
    {
      requester: sajid,
      recipientName: 'Imran Kabir',
      recipientDistrict: 'Bogura',
      recipientUpazila: 'Bogura Sadar',
      hospitalName: 'Shaheed Ziaur Rahman Medical College',
      fullAddress: 'Silimpur, Bogura',
      bloodGroup: 'O+',
      offsetDays: 2,
      donationTime: '09:30',
      requestMessage: 'Road accident emergency at emergency ward bed 14.',
      status: 'pending',
      createdDaysAgo: 35,
    },
    {
      requester: rafiq,
      recipientName: 'Laila Arjuman',
      recipientDistrict: 'Pabna',
      recipientUpazila: 'Ishwardi',
      hospitalName: 'Ishwardi Upazila Health Complex',
      fullAddress: 'Station Road, Ishwardi, Pabna',
      bloodGroup: 'B+',
      offsetDays: 3,
      donationTime: '14:00',
      requestMessage: 'Urgent orthopedic fracture operation needs 1 bag B+ blood.',
      status: 'pending',
      createdDaysAgo: 1,
    },
    {
      requester: rafiq,
      recipientName: 'Delwar Hossain',
      recipientDistrict: 'Sirajganj',
      recipientUpazila: 'Sirajganj Sadar',
      hospitalName: 'Sheikh Fazilatunnessa Hospital',
      fullAddress: 'Hospital Road, Sirajganj',
      bloodGroup: 'O-',
      offsetDays: 1,
      donationTime: '10:00',
      requestMessage: 'Urgent pediatric surgery requires rare O- unit today.',
      status: 'inprogress',
      createdDaysAgo: 1,
      pledgedDonor: rafiq,
    },
    // Khulna Division
    {
      requester: rafiq,
      recipientName: 'Mahmudul Haque',
      recipientDistrict: 'Khulna',
      recipientUpazila: 'Dumuria',
      hospitalName: 'Khulna Medical College Hospital',
      fullAddress: 'Boyra Main Rd, Khulna',
      bloodGroup: 'B-',
      offsetDays: 4,
      donationTime: '10:00',
      requestMessage: 'Scheduled orthopedic surgery backup donor needed.',
      status: 'pending',
      createdDaysAgo: 8,
    },
    {
      requester: rafiq,
      recipientName: 'Nasrin Akter',
      recipientDistrict: 'Jashore',
      recipientUpazila: 'Jashore Sadar',
      hospitalName: 'Jashore 250 Bed General Hospital',
      fullAddress: 'Hospital Road, Jashore',
      bloodGroup: 'A+',
      offsetDays: 2,
      donationTime: '11:45',
      requestMessage: 'Delivery ward patient needs fresh A+ donor nearby.',
      status: 'pending',
      createdDaysAgo: 2,
    },
    {
      requester: tanjila,
      recipientName: 'Rezaul Karim',
      recipientDistrict: 'Kushtia',
      recipientUpazila: 'Kushtia Sadar',
      hospitalName: 'Kushtia General Hospital',
      fullAddress: 'College More, Kushtia',
      bloodGroup: 'AB-',
      offsetDays: 3,
      donationTime: '15:30',
      requestMessage: 'Internal bleeding patient in ICU urgently requires AB- donor.',
      status: 'pending',
      createdDaysAgo: 0,
    },
    {
      requester: donor1,
      recipientName: 'Shahana Parvin',
      recipientDistrict: 'Satkhira',
      recipientUpazila: 'Satkhira Sadar',
      hospitalName: 'Satkhira Medical College Hospital',
      fullAddress: 'Binerpota, Satkhira',
      bloodGroup: 'O+',
      offsetDays: -5,
      donationTime: '10:20',
      requestMessage: 'Transfusion completed safely for anemia treatment.',
      status: 'done',
      createdDaysAgo: 7,
      pledgedDonor: donor1,
    },
    // Barishal, Rangpur, Mymensingh, Cumilla & central hubs
    {
      requester: admin,
      recipientName: 'Hafizur Rahman',
      recipientDistrict: 'Barishal',
      recipientUpazila: 'Barishal Sadar (Kotwali)',
      hospitalName: 'Sher-e-Bangla Medical College Hospital',
      fullAddress: 'Band Road, Barishal',
      bloodGroup: 'A+',
      offsetDays: 1,
      donationTime: '09:15',
      requestMessage: 'Major abdominal surgery scheduled; please reach blood bank before 9 AM.',
      status: 'pending',
      createdDaysAgo: 1,
    },
    {
      requester: admin,
      recipientName: 'Sharifa Begum',
      recipientDistrict: 'Rangpur',
      recipientUpazila: 'Rangpur Sadar',
      hospitalName: 'Rangpur Medical College Hospital',
      fullAddress: 'Medical Purbo Gate, Rangpur',
      bloodGroup: 'B+',
      offsetDays: 2,
      donationTime: '13:30',
      requestMessage: 'Thalassemia patient monthly transfusion scheduled.',
      status: 'pending',
      createdDaysAgo: 3,
    },
    {
      requester: admin,
      recipientName: 'Ashraful Haque',
      recipientDistrict: 'Dinajpur',
      recipientUpazila: 'Dinajpur Sadar',
      hospitalName: 'M Abdur Rahim Medical College',
      fullAddress: 'Hospital Rd, Dinajpur',
      bloodGroup: 'O+',
      offsetDays: -14,
      donationTime: '12:00',
      requestMessage: 'Request canceled after patient received blood from relative.',
      status: 'canceled',
      createdDaysAgo: 15,
    },
    {
      requester: volunteer,
      recipientName: 'Farida Khatun',
      recipientDistrict: 'Mymensingh',
      recipientUpazila: 'Mymensingh Sadar',
      hospitalName: 'Mymensingh Medical College Hospital',
      fullAddress: 'Charpara, Mymensingh',
      bloodGroup: 'A-',
      offsetDays: 1,
      donationTime: '10:50',
      requestMessage: 'Post-accident hemoglobin drop; urgent A- donor requested.',
      status: 'pending',
      createdDaysAgo: 0,
    },
    {
      requester: donor1,
      recipientName: 'Monowara Begum',
      recipientDistrict: 'Cumilla',
      recipientUpazila: 'Adarsha Sadar',
      hospitalName: 'Cumilla Medical College Hospital',
      fullAddress: 'Kuchaitoli, Cumilla',
      bloodGroup: 'O+',
      offsetDays: 2,
      donationTime: '14:15',
      requestMessage: 'Dialysis patient requires fresh whole blood transfusion.',
      status: 'inprogress',
      createdDaysAgo: 2,
      pledgedDonor: donor1,
    },
    {
      requester: sajid,
      recipientName: 'Golam Mostafa',
      recipientDistrict: 'Gazipur',
      recipientUpazila: 'Gazipur Sadar',
      hospitalName: 'Shaheed Tajuddin Ahmad Medical College',
      fullAddress: 'Joydebpur, Gazipur',
      bloodGroup: 'B+',
      offsetDays: 3,
      donationTime: '10:00',
      requestMessage: 'Surgical emergency reserve unit needed at ward 3.',
      status: 'pending',
      createdDaysAgo: 1,
    },
    {
      requester: tanjila,
      recipientName: 'Sultana Razia',
      recipientDistrict: 'Narayanganj',
      recipientUpazila: 'Narayanganj Sadar',
      hospitalName: 'Narayanganj 300 Bed Hospital',
      fullAddress: 'Khanpur, Narayanganj',
      bloodGroup: 'AB+',
      offsetDays: 2,
      donationTime: '11:30',
      requestMessage: 'Maternity operation backup unit requested by OBGYN department.',
      status: 'pending',
      createdDaysAgo: 4,
    },
    {
      requester: volunteer,
      recipientName: 'Sirajul Islam',
      recipientDistrict: 'Noakhali',
      recipientUpazila: 'Begumganj',
      hospitalName: 'Noakhali General Hospital',
      fullAddress: 'Hospital Road, Maijdee, Noakhali',
      bloodGroup: 'O-',
      offsetDays: 4,
      donationTime: '09:40',
      requestMessage: 'Urgent need for O- blood for elderly cardiac patient.',
      status: 'pending',
      createdDaysAgo: 6,
    },
    {
      requester: donor1,
      recipientName: 'Ruhul Amin',
      recipientDistrict: 'Feni',
      recipientUpazila: 'Feni Sadar',
      hospitalName: 'Feni 250 Bed General Hospital',
      fullAddress: 'Sadar Hospital Road, Feni',
      bloodGroup: 'A+',
      offsetDays: -9,
      donationTime: '15:20',
      requestMessage: 'Successful recovery transfusion completed with VitalDrop donor.',
      status: 'done',
      createdDaysAgo: 11,
      pledgedDonor: tanjila,
    },
  ];

  let reqAdded = 0;
  for (const r of requestSeeds) {
    assertValidGeo(r.recipientDistrict, r.recipientUpazila);
    const exists = await DonationRequestModel.exists({
      recipientName: r.recipientName,
      hospitalName: r.hospitalName,
      bloodGroup: r.bloodGroup,
    });
    if (exists) continue;
    await DonationRequestModel.create({
      requesterId: r.requester._id,
      requesterName: r.requester.name,
      requesterEmail: r.requester.email,
      recipientName: r.recipientName,
      recipientDistrict: r.recipientDistrict,
      recipientUpazila: r.recipientUpazila,
      hospitalName: r.hospitalName,
      fullAddress: r.fullAddress,
      bloodGroup: r.bloodGroup,
      donationDate: dateStr(r.offsetDays),
      donationTime: r.donationTime,
      requestMessage: r.requestMessage,
      status: r.status,
      donorId: r.pledgedDonor ? r.pledgedDonor._id : null,
      donorName: r.pledgedDonor ? r.pledgedDonor.name : '',
      donorEmail: r.pledgedDonor ? r.pledgedDonor.email : '',
      createdAt: daysAgo(r.createdDaysAgo),
    });
    reqAdded += 1;
  }

  // 5. Idempotent funding records (15 realistic paid contributions)
  const fundingSeeds = [
    { user: donor1, amount: 2500, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1001', days: 1 },
    { user: tanjila, amount: 1000, method: 'stripe', transactionId: 'VD-SEED-STR-1002', days: 3 },
    { user: sajid, amount: 500, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1003', days: 5 },
    { user: nusrat, amount: 1500, method: 'stripe', transactionId: 'VD-SEED-STR-1004', days: 7 },
    { user: volunteer, amount: 2000, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1005', days: 9 },
    { user: rafiq, amount: 1200, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1006', days: 11 },
    { user: admin, amount: 5000, method: 'stripe', transactionId: 'VD-SEED-STR-1007', days: 13 },
    { user: donor1, amount: 750, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1008', days: 15 },
    { user: tanjila, amount: 3000, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1009', days: 17 },
    { user: sajid, amount: 1800, method: 'stripe', transactionId: 'VD-SEED-STR-1010', days: 19 },
    { user: nusrat, amount: 2200, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1011', days: 22 },
    { user: rafiq, amount: 900, method: 'stripe', transactionId: 'VD-SEED-STR-1012', days: 24 },
    { user: volunteer, amount: 1500, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1013', days: 26 },
    { user: admin, amount: 4000, method: 'sslcommerz', transactionId: 'VD-SEED-SSL-1014', days: 28 },
    { user: donor1, amount: 1000, method: 'stripe', transactionId: 'VD-SEED-STR-1015', days: 30 },
  ] as const;

  let fundsAdded = 0;
  for (const f of fundingSeeds) {
    const res = await FundingModel.updateOne(
      { transactionId: f.transactionId },
      {
        $setOnInsert: {
          userId: f.user._id,
          donorName: f.user.name,
          donorEmail: f.user.email,
          amount: f.amount,
          method: f.method,
          transactionId: f.transactionId,
          status: 'paid',
          createdAt: daysAgo(f.days),
        },
      },
      { upsert: true },
    );
    if (res.upsertedCount > 0) fundsAdded += 1;
  }

  const [totalUsers, totalRequests, totalFunds] = await Promise.all([
    UserModel.countDocuments({}),
    DonationRequestModel.countDocuments({}),
    FundingModel.countDocuments({ status: 'paid' }),
  ]);

  console.log('VitalDrop seed complete!');
  console.log(`  Users:    ${totalUsers} total (new community donors added: ${newlyCreated})`);
  console.log(`  Coverage: ALL ${BD_DISTRICTS.length} districts & ALL ${communityAccounts.length} upazilas`);
  console.log(`  Requests: ${totalRequests} total (newly added: ${reqAdded})`);
  console.log(`  Fundings: ${totalFunds} paid total (newly added: ${fundsAdded})`);
  console.log('  Admin:     admin@vitaldrop.org / Admin123');
  console.log('  Volunteer: volunteer@vitaldrop.org / Volunteer123');
  console.log('  Donor:     donor@vitaldrop.org / Donor123');
  await client.close();
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
