# Petrol Pump Manager (PPM)

A modern, full-stack web application for managing petrol pump operations efficiently. Built with Next.js, React, and MongoDB, this application provides a centralized system to track sales, manage operators, update fuel rates, and generate insightful reports.

## 🚀 Features

### Dashboard Overview
- **Real-time Stats**: View today's total sale, cash, digital (UPI/card), HP (High Pressure) payments
- **Fuel-wise Breakdown**: Analyze sales by Petrol, Diesel, Premium Petrol, CNG with quantity and revenue metrics
- **Operator-wise Analytics**: Track performance across all staff members

### Daily Sales Management
- **Multi-fuel Entry**: Record sales for Petrol, Diesel, Premium Petrol, and CNG pumps with meter readings (opening/closing) and testing quantity deduction
- **Payment Tracking**: Support Cash, Digital (UPI/cards), HP, and other payment types
- **Debt Management**: Track outstanding debts with per-entry settlement status
- **Shift Expenses**: Record shift-specific expenses (tea, snacks, etc.) deducted from totals
- **Inventory Sales**: Record sales of station accessories (thermal paper, lubricants, equipment)

### Operator & Staff Management
- Add/edit operators with contact information
- Activate/deactivate staff members
- Track performance metrics per operator

### Fuel Rate Updates
- Maintain current rates for each fuel type
- Update Petrol, Diesel, Premium Petrol, and CNG prices

### Underground Tank Monitoring
- Record physical dip readings for underground tanks (morning/evening/night shifts)
- Calculate physical stock levels based on dip chart measurements
- Water dip tracking for accurate fuel volume calculation
- Variance calculations to detect potential leakage/gain

### Customer Khata (Credit Ledger)
- Register credit customers with vehicle number, phone, and credit limit
- Track outstanding balances per customer
- Record payments via Cash/UPI/Bank Transfer/Cheque
- Prevent deletion of customers with pending debts

### Debt & Revenue Tracking
- **Daily Debts**: Manage debt entries from daily sales records
- **Monthly Debts**: Filter and track debt history by month/year
- Search debts by operator or customer name
- Export to CSV for external analysis

### Inventory Management
- Track station inventory (Stationery, Equipment, Lubricants, Accessories)
- Monitor stock levels with low-stock warnings
- Sell-through tracking for accessories

### Reports & Analytics
- **Monthly Report**: Custom date range reports showing:
  - Grand total sales across all pumps
  - Cash/Digital/HP/debt breakdowns
  - Fuel-wise consumption totals
  - Extra income and shift expenses
- Export reports to PDF or CSV
- Compare periods to track trends

## 🛠️ Tech Stack

- **Frontend**: [Next.js 16](https://nextjs.org/) (App Router), React 19, HTML5/CSS3 with CSS variables
- **Backend**: Next.js Serverless API Routes
- **Database**: [MongoDB](https://www.mongodb.com/) with native driver
- **Authentication**: Custom JWT implementation using [`jose`](https://github.com/panva/jose)
- **Icons**: Lucide React
- **PDF Export**: html2pdf.js for report export

## ⚙️ Local Development Setup

### 1. Clone the repository
```bash
git clone <your-github-repo-url>
cd PPM
```

### 2. Install dependencies
```bash
npm install
```

### 3. Environment Variables
Create a `.env.local` file in the root directory and add your MongoDB connection string, JWT secret, and optional DB credentials:

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-url>/?appName=PPM
JWT_SECRET=your_super_secret_jwt_key_here
DB_USER=<username>
DB_PASS=<password>
```

*(Note: Do not commit your `.env.local` file to version control)*

### 4. Run the development server
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## 🌐 Deployment (Vercel)

This project is configured for one-click deployment on Vercel.

1. Push your code to a GitHub repository.
2. Import the repository into Vercel.
3. **Important**: Under **Project Settings > Environment Variables** in Vercel, add `MONGODB_URI`, `JWT_SECRET`, and optional DB credentials.
4. Deploy!

### Troubleshooting Vercel Deployments

If you encounter an `SSL alert number 80` error during MongoDB Atlas login on production, ensure that your MongoDB Atlas cluster has its Network Access IP Whitelist set to allow connections from anywhere (`0.0.0.0/0`), since Vercel uses dynamic IPs.

---

🤖 Generated with [Claude Code](https://claude.com/claude-code)