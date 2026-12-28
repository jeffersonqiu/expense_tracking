import type { IncomingEmail } from "../../src/lib/pipeline/types";

/**
 * Sanitised samples modelled on real alert formats (names, numbers and
 * addresses replaced). Keep the wording and table layout exactly as the
 * senders send them; parsers depend on it.
 */
const base = { labels: ["CATEGORY_UPDATES", "INBOX"], threadId: "t" };
const UOB_DISCLAIMER =
  "UOB EMAIL DISCLAIMER: Any person receiving this email and any attachment(s) contained, shall treat the information as confidential.";

export const uobPaynowIndividual: IncomingEmail = {
  ...base,
  messageId: "uob1",
  from: "unialerts@uobgroup.com",
  subject: "UOB Personal Internet Banking Notification Alerts",
  date: "2026-11-15T01:12:53Z",
  text: `You made a PayNow transfer of SGD 16.60 to ROYXX OX WEX YAXX (Mobile ending 7994) on your a/c ending 0856 at 9:12AM SGT, 15 Nov 26. If unauthorised, call UOB 24/7 Fraud Hotline.\n${UOB_DISCLAIMER}`,
};

export const uobPaynowBusiness: IncomingEmail = {
  ...base,
  messageId: "uob2",
  from: "unialerts@uobgroup.com",
  subject: "UOB Personal Internet Banking Notification Alerts",
  date: "2026-11-15T04:29:32Z",
  text: `You made a PayNow transfer of SGD 14.00 to Qashier-85 Jp Kr cui (UEN ending K7PI) on your a/c ending 0856 at 12:29PM SGT, 15 Nov 26. If unauthorised, call UOB 24/7 Fraud Hotline.\n${UOB_DISCLAIMER}`,
};

export const uobPaynowSuccess: IncomingEmail = {
  ...base,
  messageId: "uob3",
  from: "unialerts@uobgroup.com",
  subject: "UOB Personal Internet Banking Notification Alerts",
  date: "2026-11-15T04:46:51Z",
  text: `UOB - Your PayNow transfer to MRK WESTERN KITCHEN on 15-Nov-2026 is successful.\n${UOB_DISCLAIMER}`,
};

export const uobCard: IncomingEmail = {
  ...base,
  messageId: "uob4",
  from: "unialerts@uobgroup.com",
  subject: "UOB - Transaction Alert",
  date: "2026-11-03T10:51:19Z",
  text: `A transaction of SGD 4490.00 was made with your UOB Card ending 1234 on 03/11/26 at GAIN CITY-FUNAN MAIN. If unauthorised, call 24/7 Fraud Hotline now\n${UOB_DISCLAIMER}`,
};

export const uobReversal: IncomingEmail = {
  ...base,
  messageId: "uob5",
  from: "unialerts@uobgroup.com",
  subject: "Your transaction has been reversed",
  date: "2026-11-15T01:47:15Z",
  text: `A transaction of 10.60 SGD made with your UOB card ending 1234 on 15 Nov 26, 9:47AM at Grab* A-A34SFGPGXWAIAV has been reversed.\n${UOB_DISCLAIMER}`,
};

export const uobRefund: IncomingEmail = {
  ...base,
  messageId: "uob6",
  from: "unialerts@uobgroup.com",
  subject: "Your transaction has been refunded",
  date: "2026-11-12T03:20:41Z",
  text: `A refund of SGD49.70 from IKEA has been made to your UOB card ending 1234 on 08 Nov 2026. The refund will be posted in your next statement.\n${UOB_DISCLAIMER}`,
};

export const uobStatement: IncomingEmail = {
  ...base,
  messageId: "uob7",
  from: "unialerts@uobgroup.com",
  subject: "Your eStatement/eAdvice is ready for viewing",
  date: "2026-11-07T05:54:18Z",
  text: `Dear Customer, your One Account eStatement is ready for viewing. Log in to UOB TMRW or Personal Internet Banking to view it.\n${UOB_DISCLAIMER}`,
};

export const ocbcGooglePay: IncomingEmail = {
  ...base,
  messageId: "ocbc1",
  from: "Notifications@ocbc.com",
  subject: "Your funds transfer via Google Pay is successful",
  date: "2026-11-15T03:59:58Z",
  text: `Dear Valued Customer\n\nSGD13.50 was sent to TAX LEX HUXX using his/her mobile number (+XXXXXX1918) from the account you linked to Google Pay.\n\nHere are the details:\nDate of transfer: 15-Nov-2026\nTime of transfer: 11:59 AM SG Time\n\nIf you have any questions, please call our Personal Banking hotline.`,
};

export const tadaReceipt: IncomingEmail = {
  ...base,
  messageId: "tada1",
  from: "hailing@tada.global",
  subject: "[TADA] Receipt",
  date: "2026-11-15T04:13:23Z",
  text: `# Receipt Total Fee Charged\n*13.50 SGD*\n\n| Ride Fare | 11.50 SGD |\n| Platform Fee (incl. GST) | 1.10 SGD |\n| Fuel Support | 0.90 SGD |\n| | |\n\n------------------------------\n\n| Pick-up Date and Time | 15-11-2026 11:59 ~ 12:13 |\n| Ride Type | AnyTADA |\n| Driver's Name | DRIVER NAME |\n| Booking Code | 01a1dd55 |\n| Payment Method | Cash |\n`,
};

export const grabRide: IncomingEmail = {
  ...base,
  messageId: "grab1",
  from: "Grab <no-reply@grab.com>",
  subject: "Your Grab E-Receipt",
  date: "2026-11-11T00:30:43Z",
  text: ` Grab E-Receipt\n\n| |\n| Standard | Car or taxi | |\n\n| |\n| Hope you enjoyed your ride! Picked up on 11 November 2026 Booking ID: A-A2KCSPPWXBA7AV | |\n\n| |\n| Total Paid | S$21.40 |\n\nBreakdown\n\n| Fare | 19.30 |\n| Platform & partner fee | 1.20 |\n| Fuel Surcharge | 0.90 |\n\n| Total Paid | 21.40 |\n\n| Passenger Test User Profile PERSONAL | Paid by |\n| | 1234 | 21.40 |\n`,
};

export const grabPromo: IncomingEmail = {
  ...base,
  labels: ["CATEGORY_PROMOTIONS", "INBOX"],
  messageId: "grab2",
  from: "Grab Singapore <no-reply@grab.com>",
  subject: "Food you love, delivered in a few taps",
  date: "2026-11-15T07:31:29Z",
  text: "Enjoy all your favourites in one place, with prices that won't break the bank. Save S$5 today.",
};

export const shopeePayment: IncomingEmail = {
  ...base,
  messageId: "shopee1",
  from: "Shopee <info@mail.shopee.sg>",
  subject: "Your payment has been confirmed",
  date: "2026-11-14T04:42:24Z",
  text: `| Hi user, Your payment for order #2611149KT4UDMX has been confirmed. |\n| ORDER DETAILS |\n| Order ID: | #2611149KT4UDMX |\n| Order Date: | 14 Nov 2026 12:41:57 |\n| Seller: | uf_technology [](https://shopee.sg/x) |\n\n| 1. UFTECH UK 3 Pin Plug to C7 Power Cord | Figure 8 Cable |\n| Variation: | Side Angle 2m |\n| Quantity: | 1 |\n| Price: | S$10.90 |\n\n| Merchandise Subtotal: | S$10.90 |\n| Shipping Fee: | S$1.99 |\n| Total Payment: | S$12.89 |\n\n| PAYMENT DETAILS |\n| Payment Method: | SPayLater |\n| Payment Date: | 14 Nov 2026 12:42:21 |\n| Amount Paid: | S$12.89 |\n`,
};

export const shopeeDelivered: IncomingEmail = {
  ...base,
  messageId: "shopee2",
  from: "Shopee <info@mail.shopee.sg>",
  subject: "Your order #2611149KT4UDMX has been delivered",
  date: "2026-11-15T08:37:11Z",
  text: "We are pleased to inform you that #2611149KT4UDMX has been delivered. Once you confirm, payment will be made to the seller.",
};

export const stripeIdr: IncomingEmail = {
  ...base,
  messageId: "stripe1",
  from: "Grok xAI <receipts+acct_1Pk@stripe.com>",
  subject: "Your Grok xAI receipt [#1349-9139]",
  date: "2026-11-11T14:40:56Z",
  text: "Receipt from Grok xAI Receipt #1349-9139\nAmount paid\nRp294,500.00\n\nDate paid\nNovember 11, 2026 at 6:39:34 AM PST\n\nPayment method\n- 1234\n\nSummary\n\n- - Payment to Grok xAI : Rp294,500.00\n\n- Amount paid : Rp294,500.00\n",
};

export const simbaBill: IncomingEmail = {
  ...base,
  messageId: "simba1",
  from: "SIMBA Mobile <notifications@my.simba.sg>",
  subject: "Your SIMBA Invoice",
  date: "2026-11-10T03:02:54Z",
  text: ` Your SIMBA Invoice\n\n| |\n| 10-11-2026 Dear User, We have received your payment for the order below: |\n\n| Invoice Number: | ORDER#25352850 |\n| Order ID: | 25352850 |\n| Payment Date: | 10-11-2026 |\n| Amount Paid: | SGD 10 |\n`,
};

export const coinhakoBuy: IncomingEmail = {
  ...base,
  messageId: "coin1",
  from: "Coinhako <notifications@coinhako.com>",
  subject: "Your order to buy 0.00059814 BTC on November 15, 2026, 15:02 (UTC+8) is completed",
  date: "2026-11-15T07:06:01Z",
  text: `Dear USER,\n\n* You have successfully purchased 0.00059814 BTC *. View the order receipt below:\n\n| Order ID: | befc63c1 |\n| Date: | November 15, 2026, 15:02 (UTC+8) |\n\n| YOU PAID | |\n| Amount: | S$50 |\n| BTC/SGD Price: | S$83,174.35 |\n| Payment Method: | Coinhako Wallet |\n\n| YOU RECEIVED | |\n| Coinhako Fee: | S$0.25 |\n| Final Amount (Net): | BTC 0.00059814 |\n`,
};

export const newsletter: IncomingEmail = {
  ...base,
  messageId: "news1",
  from: "TLDR <dan@tldrnewsletter.com>",
  subject: "Gemini 4 Hydrogen, self-hosted agents",
  date: "2026-11-13T14:57:20Z",
  text: "Google introduced a fast model. Pricing starts at $2 per month for the subscription tier.",
};

export const unknownReceipt: IncomingEmail = {
  ...base,
  messageId: "unk1",
  from: "orders@somecafe.example",
  subject: "Your receipt from Some Cafe",
  date: "2026-11-13T05:00:00Z",
  text: "Thanks for your order! Total charged: S$8.40. Paid with Visa ending 1111.",
};

// Wise "Transfer sent" (names and amounts are made up)
const wiseBody = (headline: string, details: string) =>
  ` Wise. Your account for the world's money\n\n| |\n| Hello Alex, |\n\n| |\n| # ${headline} |\n\n| |\n| Your money got there in just 4 seconds. |\n| ## Transfer details |\n| ${details} |\n\n| View transfer details |\n| Thanks, |\n| The Wise team |`;

export const wiseToFoundation: IncomingEmail = {
  ...base,
  messageId: "wise1",
  from: "Wise <noreply@wise.com>",
  subject: "Transfer sent (#1111111111)",
  date: "2026-11-28T05:19:00Z",
  text: wiseBody("1,395,000 IDR is now in Yayasan Contoh Harapan's account.",
    "Amount: 99.30 SGD Rate: 1 SGD = 14,221.50 IDR Wise fee: 1.21 SGD Sent at: 13:19 (GMT+08:00) on 28 November 2026 Transfer Number: #1111111111"),
};

export const wiseToPerson: IncomingEmail = {
  ...wiseToFoundation,
  messageId: "wise2",
  subject: "Transfer sent (#2222222222)",
  text: wiseBody("300,000 IDR is now in Budi Santoso's account.",
    "Amount: 300,000 IDR Wise fee: 0 IDR Sent at: 17:17 (GMT+08:00) on 24 October 2026 Transfer Number: #2222222222"),
};

export const wiseToSelf: IncomingEmail = {
  ...wiseToFoundation,
  messageId: "wise3",
  subject: "Transfer sent (#3333333333)",
  text: wiseBody("9,057,500 IDR is now in your account.",
    "Amount: 639.54 SGD Rate: 1 SGD = 14,221.50 IDR Wise fee: 2.60 SGD Sent at: 12:52 (GMT+08:00) on 28 November 2026 Transfer Number: #3333333333"),
};

export const wisePaused: IncomingEmail = {
  ...wiseToFoundation,
  messageId: "wise4",
  subject: "Transfer of SGD to 200.0 SGD paused",
  text: "We've paused your transfer. Please verify.",
};

// Wise as Apps Script's getPlainBody delivers it: no markdown, heavy padding.
const pad = "\n  \n​\n".repeat(400);
export const wisePlain: IncomingEmail = {
  ...base,
  messageId: "wise5",
  from: "Wise <noreply@wise.com>",
  subject: "Transfer sent (#4444444444)",
  date: "2026-11-28T05:00:12Z",
  text: ` Wise. Your account for the world's money${pad}Hello Alex,\n50,000 IDR is now in Siti Rahma's account.\n\nYour money got there in just 3 seconds. Now that's what we call maximum\nease at full speed.${pad}Transfer details\nAmount: 4.47 SGD\nRate: 1 SGD = 14,221.50 IDR\nWise fee: 0.95 SGD\nSent at: 13:00 (GMT+08:00) on 28 November 2026\nTransfer Number: #4444444444\n${pad}Thanks,\nThe Wise team`,
};

export const wisePlainNoDetails: IncomingEmail = {
  ...wisePlain,
  messageId: "wise6",
  text: ` Wise.${pad}Hello Alex,\n50,000 IDR is now in Siti Rahma's account.${pad}Thanks,\nThe Wise team`,
};

// UOB card bill payments and transfers (numbers changed)
const uobDisclaimer = "\n\nUOB EMAIL DISCLAIMER: Any person receiving this email shall treat this email as confidential.";
export const uobBillToCard: IncomingEmail = {
  ...base, messageId: "uobbill1", from: "unialerts@uobgroup.com", subject: "UOB Personal Internet Banking Notification Alerts",
  date: "2026-11-28T05:13:55Z",
  text: "You made/scheduled a bill payment(s) of SGD 2377.83 to UOB Cards on your a/c ending 1111 at 1:13PM SGT, 28 Nov 26. Bill ref: ending 2222. If unauthorised, call UOB 24/7 Fraud Hotline." + uobDisclaimer,
};
export const uobBillToHsbc: IncomingEmail = { ...uobBillToCard, messageId: "uobbill2", text: uobBillToCard.text.replace("SGD 2377.83 to UOB Cards", "SGD 499.36 to HSBC CC") };
export const uobBillToUtility: IncomingEmail = { ...uobBillToCard, messageId: "uobbill3", text: uobBillToCard.text.replace("SGD 2377.83 to UOB Cards", "SGD 86.00 to Town Council") };
export const uobTransferToCiti: IncomingEmail = {
  ...uobBillToCard, messageId: "uobft1", date: "2026-11-28T05:10:03Z",
  text: "You made/scheduled a funds transfer(s) of SGD 760.70 to CITIBANK a/c ending 3333 from your a/c ending 1111 at 1:09PM SGT, 28 Nov 26. If unauthorised, call UOB 24/7 Fraud Hotline." + uobDisclaimer,
};
export const uobTransferOwn: IncomingEmail = { ...uobTransferToCiti, messageId: "uobft2", text: uobTransferToCiti.text.replace("SGD 760.70 to CITIBANK a/c ending 3333", "SGD 1500.00 to OCBC a/c ending 4444") };
export const uobFastOk: IncomingEmail = { ...uobTransferToCiti, messageId: "uobft3", subject: "UOB-FAST Funds Transfer Status", text: "UOB-Your FAST funds transfer to New Citi CC on 28-Nov-2026 is successful" + uobDisclaimer };

// Citibank
export const citiPaymentReceived: IncomingEmail = {
  ...base, messageId: "citi1", from: "Citibank Singapore <alerts@citibank.com.sg>", subject: "Citi Alerts - Credit Card/Ready Credit Payment Received",
  date: "2026-11-28T05:10:02Z",
  text: "Credit Card Payment Received Alert\n\nDear Customer,\nWe would like to inform you that we have received the following Credit payment on your Citi Cash Back+ Card:\n\nCard Number : XXXX-XXXX-XXXX-3333\nTransaction Date : 28/11/2026\nTransaction Amount : SGD 760.70\nRemaining Statement Balance : SGD 0.00\n\nKindly be informed that you still have a minimum payment of SGD 0.00 that is due by 10/12/2026.\n\nThank you for using Citi Alerts.",
};
export const citiCharge: IncomingEmail = {
  ...citiPaymentReceived, messageId: "citi2", subject: "Citi Alerts - Credit Card/Ready Credit Transaction", date: "2026-11-28T06:26:53Z",
  text: "Dear Customer,\nWe would like to inform you that there is a charge made on your Citi PremierMiles Card:\n\nAccount Number : XXXX-XXXX-XXXX-5555\nTransaction date : 28/11/26\nTransaction time : 14:26:51\nTransaction amount : IDR69000.00\nTransaction details : SALAD BAR JAKARTA IDN\n\nThank you for using Citi Alerts.\n\nCitibank Online",
};
export const citiNotice: IncomingEmail = { ...citiPaymentReceived, messageId: "citi3", subject: "Threshold Change Alert", text: "Your alert threshold has been updated." };

export const ocbcTransfer: IncomingEmail = {
  ...base, messageId: "ocbcft1", from: "Notifications@ocbc.com", subject: "We have processed your funds transfer request", date: "2026-11-28T05:35:09Z",
  text: "We have processed your funds transfer request\n\nDear Valued Customer\n\nWe have received your request to make the following transfer:\n\n| Date of Transfer | : | 28 Nov 2026 |\n| Time of Transfer | : | 01.35 PM SGT |\n| Amount | : | SGD 204.88 |\n| From your account | : | OCBC FRANK Account (-271111) |\n| To account | : | Alex's UOB One (-382222) at UNITED OVERSEAS BANK LTD |\n| Reference number | : | 2611280010100000 |\n\nYou can log in to OCBC Online Banking.",
};

export const uobPaynowCoinhako: IncomingEmail = {
  ...base, messageId: "uobinv1", from: "unialerts@uobgroup.com", subject: "UOB Personal Internet Banking Notification Alerts", date: "2026-11-28T09:57:25Z",
  text: "You made a PayNow transfer of SGD 2000.00 to SBI COINHAKO TECH PL (UEN ending RSGD) on your a/c ending 1111 at 5:57PM SGT, 28 Nov 26. If unauthorised, call UOB 24/7 Fraud Hotline.",
};

// Grab Indonesia: "Rp59.400" (dot = thousands separator, no cents)
export const grabJakarta: IncomingEmail = {
  ...base, messageId: "grabid1", from: "Grab <no-reply@grab.com>", subject: "Your Grab E-Receipt", date: "2026-11-29T05:28:23Z",
  text: " Grab E-Receipt\n\n| |\n| Car Premium | |\n\n| |\n| Hope you enjoyed your ride! Picked up on 29 November 2026 Booking ID: A-XXXX | |\n\n| |\n| Total Paid | Rp59.400 |\n\nBreakdown\n\n| Fare | 52.000 |\n| Platform Fee | 1.000 |\n| Foreign service fee | 4.400 |\n\n| Total Paid | 59.400 |\n\n| Passenger Profile PERSONAL | Paid by |\n| | 9742 | 59.400 |",
};

// Hotel deposit hold at check-in (Citi) and a UOB released hold
export const citiHotelHold: IncomingEmail = {
  ...base, messageId: "citihold", from: "Citibank Singapore <alerts@citibank.com.sg>", subject: "Citi Alerts - Credit Card/Ready Credit Transaction", date: "2026-11-29T05:36:27Z",
  text: "Dear Customer,\nWe would like to inform you that there is a charge made on your Citi PremierMiles Card:\n\nAccount Number : XXXX-XXXX-XXXX-5555\nTransaction date : 29/11/26\nTransaction time : 13:36:25\nTransaction amount : IDR20000000.00\nTransaction details : RAFFLES JAKARTA-HO JAKARTA SLT IDN\n\nThank you for using Citi Alerts.",
};
export const uobHoldReleased: IncomingEmail = {
  ...base, messageId: "uobrev", from: "unialerts@uobgroup.com", subject: "Your transaction has been reversed", date: "2026-11-16T14:47:23Z",
  text: "A transaction of 2480000.00 IDR made with your UOB card ending 1111 on 16 Nov 26, 10:47PM at Grab* A-XXXX has been reversed.\nUOB EMAIL DISCLAIMER: Any person receiving this email.",
};

// Card alert + merchant receipt for one spend (shapes as received; card digits and numbers changed).
const hsbcAlert = (date: string, time: string, amount: string, desc: string) =>
  `| |\n| Dear Customer Please note there was a transaction made on your HSBC credit card. |\n\n| |\n| Card Number | XXXX-XXXX-XXXX-1234 |\n| Transaction Date | ${date} |\n| Transaction Time | ${time} |\n| Transaction Amount | ${amount} |\n| Description | ${desc} |\n\n| You can also log on to the HSBC Singapore app to view your recent transactions. |\n\n------------------------------\n\n* This e-mail is confidential. It may also be legally privileged. *`;
export const hsbcNimbus: IncomingEmail = {
  ...base, messageId: "hsbc1", from: "HSBC Singapore <HSBC.Bank.Singapore.Limited@notification.hsbc.com.hk>", subject: "Transaction Alerts  (Credit Card)",
  date: "2026-12-13T06:44:58Z", text: hsbcAlert("13/DEC/2026", "14:44:57", "USD24.50", "NIMBUS"),
};
export const hsbcNimbusAgain: IncomingEmail = { ...hsbcNimbus, messageId: "hsbc2", date: "2026-12-13T06:45:35Z", text: hsbcAlert("13/DEC/2026", "14:45:34", "USD24.50", "NIMBUS") };
export const hsbcLink: IncomingEmail = { ...hsbcNimbus, messageId: "hsbc3", date: "2026-11-29T14:29:10Z", text: hsbcAlert("29/NOV/2026", "22:29:06", "SGD26.84", "LINK.COM* QUILLAI,") };
export const nimbusReceipt: IncomingEmail = {
  ...base, messageId: "nimbus1", from: "Nimbus Cloud Inc. <invoice+statements@nimbus.example>", subject: "Your receipt from Nimbus Cloud Inc. #1111-2222-3333", date: "2026-12-13T06:45:45Z",
  text: "Nimbus Cloud Inc. (https://nimbus.example)\n\nNimbus Cloud Inc.\n\nReceipt from Nimbus Cloud Inc. $24.50 Paid on December 12, 2026 with - 1234 (invoice illustration [https://stripe-images.s3.amazonaws.com/emails/invoices_invoice_illustration.png])\n\nReceipt #1111-2222-3333 Payment Processing Fee Qty 1 $0.30 AI credit Qty 10 $10.00 $1.00 each Subtotal $22.48 Total excluding tax $22.48 Standard - SINGAPORE (9%) $2.02 Total $24.50 Amount paid $24.50 Download receipt (https://dashboard.stripe.com/receipts/x) Download invoice (https://pay.stripe.com/invoice/x)\n\nQuestions? Visit our support site (https://nimbus.example/support) or contact us at support@nimbus.example (support@nimbus.example).\n\nPowered by stripe logo (https://stripe.com)",
};
export const linkReceipt: IncomingEmail = {
  ...base, messageId: "link1", from: "Link <notifications@link.com>", subject: "Your QuillAI, Inc receipt", date: "2026-11-29T14:29:17Z",
  text: "QuillAI, Inc\n$20.00\nCharged S$26.84 using 1 USD = 1.3420 SGD\nView purchase : https://app.link.com/view?x\n\nYou’ll see a charge from LINK.COM* QUILLAI, on your statement.\nDate\n\nNovember 29, 2026\n\nPayment method\n\nVisa •••• 1234\n\nReceipt number\n\n1111-2222 (Download) (https://dashboard.stripe.com/receipts/x)\n\nSold through Link",
};

// A contractor billing through Xero, paid by PayNow (shapes as received; names and numbers changed).
export const xeroInvoice: IncomingEmail = {
  ...base, messageId: "xinv", from: "Pat Lee <messaging-service@post.xero.com>", subject: "Invoice AI-INV-0001 from ACME INTERIORS PTE. LTD. for Sam Tan", date: "2026-11-18T01:44:56Z",
  text: "  Invoice AI-INV-0001 from ACME INTERIORS PTE. LTD. for Sam Tan\n\n                                  ACME INTERIORS PTE. LTD.\n\n                                  $2,345.60\n\n                                      SGD\n\n                                  Due 25 Nov 2026\n\n                                  Invoice #: AI-INV-0001\n\n                                           View Invoice\n\n                                            Hi ,\n\nHere's invoice AI-INV-0001 for SGD 2,345.60.\n\nThe amount outstanding of SGD 2,345.60 is due on 25 November 2026.\n\nView your bill online: https://in.xero.com/x\n\nIf you have any questions, please let us know.\n\nThanks,\nACME INTERIORS PTE. LTD.\n\n Amount Due\n SGD 2,345.60\n\n                                       View full invoice and pay\n",
};
export const uobPaynowAcme: IncomingEmail = {
  ...base, messageId: "uobacme", from: "unialerts@uobgroup.com", subject: "UOB Personal Internet Banking Notification Alerts", date: "2026-12-12T04:18:41Z",
  text: "You made a PayNow transfer of SGD 2345.60 to ACME INTERIORS PTE (UEN ending 111X) on your a/c ending 1111 at 12:18PM SGT, 12 Dec 26. If unauthorised, call UOB 24/7 Fraud Hotline.\n\nUOB EMAIL DISCLAIMER: Any person receiving this email shall treat this email as confidential.",
};
export const xeroReceipt: IncomingEmail = {
  ...base, messageId: "xrec", from: "Pat Lee <messaging-service@post.xero.com>", subject: "Receipt for Sam Tan for SGD 2,345.60 from ACME INTERIORS PTE. LTD.", date: "2026-12-14T01:13:54Z",
  text: "Hi,\n\nAttached is a receipt for your payment of SGD 2,345.60. No action required.\n\nIf you have any questions, please let us know.\n\nThanks,\nACME INTERIORS PTE. LTD.",
};

// One ride charged in two parts: the upfront fare at booking, the rest when it ended.
const uobGrabCard = (amount: string, ref: string) =>
  `A transaction of SGD ${amount} was made with your UOB Card ending 1111 on 16/12/26 at Grab* ${ref}. If unauthorised, call 24/7 Fraud Hotline now\n\nUOB EMAIL DISCLAIMER: Any person receiving this email shall treat this email as confidential.`;
export const uobGrabUpfront: IncomingEmail = { ...base, messageId: "ug1", from: "unialerts@uobgroup.com", subject: "UOB - Transaction Alert", date: "2026-12-16T08:58:46Z", text: uobGrabCard("25.40", "A-A1111AAAAAAAAV") };
export const uobGrabRest: IncomingEmail = { ...base, messageId: "ug2", from: "unialerts@uobgroup.com", subject: "UOB - Transaction Alert", date: "2026-12-16T09:50:03Z", text: uobGrabCard("5.60", "A-A1111AAAAAAAAV") };
export const grabRideSplit: IncomingEmail = {
  ...base, messageId: "gr2", from: "Grab <no-reply@grab.com>", subject: "Your Grab E-Receipt", date: "2026-12-16T09:50:37Z",
  text: " Grab E-Receipt\n\n| |\n\n| |\n| Standard | Car or taxi | |\n\n| |\n| Hope you enjoyed your ride! Picked up on 16 December 2026 Booking ID: A-A2222BBBBBBBBV | |\n\n| |\n\n| |\n| Total Paid | S$31.00 |\n\nBreakdown\n\n| Fare | 28.90 |\n| Platform & partner fee | 1.20 |\n| Fuel Surcharge | 0.90 |\n\n| Total Paid | 31.00 |\n\n| Passenger Sam Tan Profile PERSONAL | Paid by |\n| | 1111 | 31.00 |\n",
};

// Wise top-ups: the bank leg and Wise's own emails (shapes as received; names and amounts changed).
export const uobPaynowWiseJar: IncomingEmail = {
  ...base, messageId: "uobwise", from: "unialerts@uobgroup.com", subject: "UOB Personal Internet Banking Notification Alerts", date: "2026-12-16T20:50:47Z",
  text: "You made a PayNow transfer of SGD 500.00 to WISE ASIA-PACIFIC PT (VPA ending WISE) on your a/c ending 1111 at 4:50AM SGT, 17 Dec 26. If unauthorised, call UOB 24/7 Fraud Hotline.\n\nUOB EMAIL DISCLAIMER: Any person receiving this email shall treat this email as confidential.",
};
const wiseNote = (line: string) =>
  ` Wise. Your account for the world's money\n\n| |\n| Hello Alex, |\n\n| |\n\n| |\n| ${line} |\n\n| |\n| |\n\n| And it’s ready to be used. |\n\n| |\n| Thanks, |\n| The Wise team |`;
export const wiseJarTopUp: IncomingEmail = {
  ...base, messageId: "wjar", from: "Wise <noreply@wise.com>", subject: "358.66 EUR added to Trip Pot", date: "2026-12-16T20:50:59Z",
  text: wiseNote("You added 358.66 EUR to Trip Pot."),
};
export const wiseBalanceTopUp: IncomingEmail = {
  ...wiseJarTopUp, messageId: "wbal", subject: "You’ve added to your balance", text: wiseNote("You added 2000 SGD to your balance."),
};
export const wiseAccountTopUp: IncomingEmail = {
  ...wiseJarTopUp, messageId: "wacc", subject: "Money added to your account", text: wiseNote("You added 120 AED to your account."),
};
const wiseJarSpend = (line: string) =>
  ` Wise. Your account for the world's money\n\n| |\n| Hello Alex, |\n\n| |\n\n| |\n| # ${line} |\n| This transaction was made at 13:41 (GMT+08:00) on 18 December 2026 using money from Trip Pot. |\n| Want to see all transactions for Trip Pot in one place? Just log back into your Wise account. |\n\n| |\n| Thanks, |\n| The Wise team |`;
export const wiseJarSpendMine: IncomingEmail = {
  ...base, messageId: "wjs1", from: "Wise <noreply@wise.com>", subject: "Trip Pot: 100 EUR spent at Calzature Uno", date: "2026-12-17T12:35:13Z",
  text: wiseJarSpend("You spent 100 EUR at Calzature Uno."),
};
export const wiseJarSpendOther: IncomingEmail = {
  ...wiseJarSpendMine, messageId: "wjs2", subject: "Trip Pot: Sam Lee spent 8.60 EUR at Caffe Due", date: "2026-12-18T05:41:45Z",
  text: wiseJarSpend("8.60 EUR spent at Caffe Due by Sam Lee."),
};
export const wiseJoinedJar: IncomingEmail = { ...wiseJarTopUp, messageId: "wjoin", subject: "You were added to Trip Pot", text: wiseNote("Sam Lee added you to Trip Pot.") };

// OCBC Google Pay transfer to a person (names masked as OCBC sends them; made-up).
export const ocbcGooglePayPartner: IncomingEmail = {
  ...base, messageId: "ocbcgp1", from: "Notifications@ocbc.com", subject: "Your funds transfer via Google Pay is successful", date: "2026-12-26T13:58:06Z",
  text: "Dear Valued Customer\n\nSGD300.00 was sent to ALEXXX TEXX using his/her mobile number (+XXXXXX1234) from the account you linked to Google Pay.\n\nHere are the details:\nDate of transfer: 26-Dec-2026\nTime of transfer: 9:58 PM SG Time\n\nIf you have any questions, please call our Personal Banking hotline.",
};
