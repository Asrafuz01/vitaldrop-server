import 'dotenv/config';
import { connectDatabase } from '../config/db.js';
import { initAuth, getAuth } from '../modules/auth/auth.js';
import { UserModel } from '../modules/users/user.model.js';
import { DonationRequestModel } from '../modules/requests/request.model.js';
import { FundingModel } from '../modules/funding/funding.model.js';

async function ensureAccount(params: {
  name: string;
  email: string;
  password: string;
  bloodGroup: string;
  district: string;
  upazila: string;
  role: 'admin' | 'volunteer' | 'donor';
  avatar: string;
  status?: 'active' | 'blocked';
}) {
  let existing = await UserModel.findOne({ email: params.email });
  if (!existing) {
    await getAuth().api.signUpEmail({
      body: {
        name: params.name,
        email: params.email,
        password: params.password,
        bloodGroup: params.bloodGroup,
        district: params.district,
        upazila: params.upazila,
        image: params.avatar,
      },
    });
    existing = await UserModel.findOne({ email: params.email });
  }
  if (existing) {
    existing.role = params.role;
    existing.status = params.status || 'active';
    existing.avatar = params.avatar;
    existing.bloodGroup = params.bloodGroup as typeof existing.bloodGroup;
    existing.district = params.district;
    existing.upazila = params.upazila;
    await existing.save();
  }
  return existing!;
}

async function seed() {
  console.log('Seeding VitalDrop database...');
  const { db, client } = await connectDatabase();
  initAuth(db, client);

  const admin = await ensureAccount({
    name: 'Dr. Fahmida Khan',
    email: 'admin@vitaldrop.org',
    password: 'Admin123',
    bloodGroup: 'A+',
    district: 'Dhaka',
    upazila: 'Dhanmondi',
    role: 'admin',
    avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=Fahmida%20Khan&backgroundColor=c81e3a&textColor=ffffff',
  });

  const volunteer = await ensureAccount({
    name: 'Tanvir Hasan',
    email: 'volunteer@vitaldrop.org',
    password: 'Volunteer123',
    bloodGroup: 'B+',
    district: 'Chattogram',
    upazila: 'Panchlaish',
    role: 'volunteer',
    avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=Tanvir%20Hasan&backgroundColor=0f172a&textColor=ffffff',
  });

  const donor1 = await ensureAccount({
    name: 'Arifur Rahman',
    email: 'donor@vitaldrop.org',
    password: 'Donor123',
    bloodGroup: 'O+',
    district: 'Dhaka',
    upazila: 'Dhanmondi',
    role: 'donor',
    avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=Arifur%20Rahman&backgroundColor=9f1239&textColor=ffffff',
  });

  const extraDonors = await Promise.all([
    ensureAccount({
      name: 'Tanjila Ahmed',
      email: 'tanjila@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'A+',
      district: 'Dhaka',
      upazila: 'Mirpur',
      role: 'donor',
      avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=Tanjila%20Ahmed&backgroundColor=be123c&textColor=ffffff',
    }),
    ensureAccount({
      name: 'Sajid Hasan',
      email: 'sajid@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'B+',
      district: 'Dhaka',
      upazila: 'Uttara',
      role: 'donor',
      avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=Sajid%20Hasan&backgroundColor=1e293b&textColor=ffffff',
    }),
    ensureAccount({
      name: 'Nusrat Jahan',
      email: 'nusrat@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'AB+',
      district: 'Sylhet',
      upazila: 'Sylhet Sadar',
      role: 'donor',
      avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=Nusrat%20Jahan&backgroundColor=c81e3a&textColor=ffffff',
    }),
    ensureAccount({
      name: 'Rafiqul Islam',
      email: 'rafiq@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'O-',
      district: 'Rajshahi',
      upazila: 'Boalia',
      role: 'donor',
      avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=Rafiqul%20Islam&backgroundColor=881337&textColor=ffffff',
    }),
    ensureAccount({
      name: 'Nabil Rahman',
      email: 'nabil@vitaldrop.org',
      password: 'Donor123',
      bloodGroup: 'A-',
      district: 'Khulna',
      upazila: 'Khulna Sadar',
      role: 'donor',
      status: 'blocked',
      avatar: 'https://api.dicebear.com/9.x/initials/svg?seed=Nabil%20Rahman&backgroundColor=475569&textColor=ffffff',
    }),
  ]);

  const existingReqs = await DonationRequestModel.countDocuments({});
  if (existingReqs === 0) {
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

    await DonationRequestModel.insertMany([
      {
        requesterId: donor1._id,
        requesterName: donor1.name,
        requesterEmail: donor1.email,
        recipientName: 'Rahima Begum',
        recipientDistrict: 'Dhaka',
        recipientUpazila: 'Dhanmondi',
        hospitalName: 'Dhaka Medical College Hospital',
        fullAddress: 'Zahir Raihan Rd, Ward 4, Dhaka',
        bloodGroup: 'O+',
        donationDate: dateStr(1),
        donationTime: '10:30',
        requestMessage: 'Urgent post-surgery blood transfusion required. Family is ready at the blood bank counter.',
        status: 'pending',
        createdAt: daysAgo(0),
      },
      {
        requesterId: donor1._id,
        requesterName: donor1.name,
        requesterEmail: donor1.email,
        recipientName: 'Sumaiya Akhter',
        recipientDistrict: 'Dhaka',
        recipientUpazila: 'Dhanmondi',
        hospitalName: 'Labaid Specialized Hospital',
        fullAddress: 'House 06, Road 04, Dhanmondi, Dhaka',
        bloodGroup: 'A+',
        donationDate: dateStr(2),
        donationTime: '14:30',
        requestMessage: 'Emergency cesarean procedure scheduled. Kindly contact hospital desk upon arrival.',
        status: 'inprogress',
        donorId: extraDonors[1]._id,
        donorName: extraDonors[1].name,
        donorEmail: extraDonors[1].email,
        createdAt: daysAgo(2),
      },
      {
        requesterId: donor1._id,
        requesterName: donor1.name,
        requesterEmail: donor1.email,
        recipientName: 'Nusrat Chowdhury',
        recipientDistrict: 'Sylhet',
        recipientUpazila: 'Sylhet Sadar',
        hospitalName: 'MAG Osmani Medical College Hospital',
        fullAddress: 'Medical Road, Kajolshah, Sylhet',
        bloodGroup: 'B+',
        donationDate: dateStr(-3),
        donationTime: '09:00',
        requestMessage: 'Regular thalassemia transfusion support successfully coordinated.',
        status: 'done',
        donorId: extraDonors[2]._id,
        donorName: extraDonors[2].name,
        donorEmail: extraDonors[2].email,
        createdAt: daysAgo(5),
      },
      {
        requesterId: donor1._id,
        requesterName: donor1.name,
        requesterEmail: donor1.email,
        recipientName: 'Abul Kashem',
        recipientDistrict: 'Chattogram',
        recipientUpazila: 'Panchlaish',
        hospitalName: 'Chattogram Medical College Hospital',
        fullAddress: 'K.B. Fazlul Kader Rd, Chattogram',
        bloodGroup: 'O-',
        donationDate: dateStr(0),
        donationTime: '16:00',
        requestMessage: 'Critical accident trauma case requiring O negative packed cells immediately.',
        status: 'pending',
        createdAt: daysAgo(1),
      },
      {
        requesterId: extraDonors[0]._id,
        requesterName: extraDonors[0].name,
        requesterEmail: extraDonors[0].email,
        recipientName: 'Kamal Uddin',
        recipientDistrict: 'Dhaka',
        recipientUpazila: 'Mirpur',
        hospitalName: 'National Heart Foundation Hospital',
        fullAddress: 'Plot 7/2, Section 2, Mirpur, Dhaka',
        bloodGroup: 'A-',
        donationDate: dateStr(3),
        donationTime: '11:00',
        requestMessage: 'Cardiac bypass surgery preparation. Two units requested by cardiology team.',
        status: 'pending',
        createdAt: daysAgo(3),
      },
      {
        requesterId: extraDonors[2]._id,
        requesterName: extraDonors[2].name,
        requesterEmail: extraDonors[2].email,
        recipientName: 'Ayesha Siddiqua',
        recipientDistrict: 'Rajshahi',
        recipientUpazila: 'Boalia',
        hospitalName: 'Rajshahi Medical College Hospital',
        fullAddress: 'Laxmipur Rd, Boalia, Rajshahi',
        bloodGroup: 'AB+',
        donationDate: dateStr(1),
        donationTime: '13:15',
        requestMessage: 'Anemia treatment requiring fresh whole blood donation.',
        status: 'pending',
        createdAt: daysAgo(4),
      },
      {
        requesterId: extraDonors[3]._id,
        requesterName: extraDonors[3].name,
        requesterEmail: extraDonors[3].email,
        recipientName: 'Mahmudul Haque',
        recipientDistrict: 'Khulna',
        recipientUpazila: 'Khulna Sadar',
        hospitalName: 'Khulna Medical College Hospital',
        fullAddress: 'Boyra Main Rd, Khulna',
        bloodGroup: 'B-',
        donationDate: dateStr(4),
        donationTime: '10:00',
        requestMessage: 'Scheduled orthopedic surgery backup donor needed.',
        status: 'pending',
        createdAt: daysAgo(8),
      },
      {
        requesterId: volunteer._id,
        requesterName: volunteer.name,
        requesterEmail: volunteer.email,
        recipientName: 'Shamim Hossain',
        recipientDistrict: 'Dhaka',
        recipientUpazila: 'Uttara',
        hospitalName: 'Uttara Crescent Hospital',
        fullAddress: 'Sector 3, Rabindra Sarani, Uttara, Dhaka',
        bloodGroup: 'AB-',
        donationDate: dateStr(-10),
        donationTime: '15:00',
        requestMessage: 'Dengue platelet recovery case. Request canceled after recovery.',
        status: 'canceled',
        createdAt: daysAgo(12),
      },
      {
        requesterId: admin._id,
        requesterName: admin.name,
        requesterEmail: admin.email,
        recipientName: 'Salma Begum',
        recipientDistrict: 'Dhaka',
        recipientUpazila: 'Dhanmondi',
        hospitalName: 'Bangabandhu Sheikh Mujib Medical University',
        fullAddress: 'Shahbagh, Dhaka',
        bloodGroup: 'B+',
        donationDate: dateStr(-18),
        donationTime: '10:00',
        requestMessage: 'Chemotherapy support completed successfully.',
        status: 'done',
        donorId: donor1._id,
        donorName: donor1.name,
        donorEmail: donor1.email,
        createdAt: daysAgo(20),
      },
      {
        requesterId: extraDonors[1]._id,
        requesterName: extraDonors[1].name,
        requesterEmail: extraDonors[1].email,
        recipientName: 'Imran Kabir',
        recipientDistrict: 'Bogura',
        recipientUpazila: 'Bogura Sadar',
        hospitalName: 'Shaheed Ziaur Rahman Medical College',
        fullAddress: 'Silimpur, Bogura',
        bloodGroup: 'O+',
        donationDate: dateStr(2),
        donationTime: '09:30',
        requestMessage: 'Road accident emergency at emergency ward bed 14.',
        status: 'pending',
        createdAt: daysAgo(35),
      },
    ]);
  }

  const existingFunds = await FundingModel.countDocuments({});
  if (existingFunds === 0) {
    await FundingModel.insertMany([
      {
        userId: donor1._id,
        donorName: donor1.name,
        donorEmail: donor1.email,
        amount: 2500,
        method: 'sslcommerz',
        transactionId: 'VD-SEED-SSL-1001',
        status: 'paid',
      },
      {
        userId: extraDonors[0]._id,
        donorName: extraDonors[0].name,
        donorEmail: extraDonors[0].email,
        amount: 1000,
        method: 'stripe',
        transactionId: 'VD-SEED-STR-1002',
        status: 'paid',
      },
      {
        userId: extraDonors[1]._id,
        donorName: extraDonors[1].name,
        donorEmail: extraDonors[1].email,
        amount: 500,
        method: 'sslcommerz',
        transactionId: 'VD-SEED-SSL-1003',
        status: 'paid',
      },
      {
        userId: extraDonors[2]._id,
        donorName: extraDonors[2].name,
        donorEmail: extraDonors[2].email,
        amount: 1500,
        method: 'stripe',
        transactionId: 'VD-SEED-STR-1004',
        status: 'paid',
      },
      {
        userId: volunteer._id,
        donorName: volunteer.name,
        donorEmail: volunteer.email,
        amount: 2000,
        method: 'sslcommerz',
        transactionId: 'VD-SEED-SSL-1005',
        status: 'paid',
      },
    ]);
  }

  console.log('VitalDrop seed complete!');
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
