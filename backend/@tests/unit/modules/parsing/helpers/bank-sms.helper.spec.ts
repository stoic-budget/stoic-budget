import {
	isSkippedSms,
	type ParsedSms,
	parseBankSms,
	type SmsReading,
	splitSmsBatch,
} from "@/modules/parsing/helpers/bank-sms.helper";

// Every message below is invented: real messages' shapes, made-up shops, people and numbers.
const RECEIVED = new Date(2026, 10, 30, 12, 0);
const TODAY = "2026-11-30";
const SHOP = "ACME Store";
const PERSON = "MEMBER ONE";
const TAIL = "0001";

function parsed(reading: SmsReading): ParsedSms {
	if (isSkippedSms(reading)) {
		throw new Error(`expected a payment, got ${reading.ignored}`);
	}
	return reading;
}

const read = (text: string) => parsed(parseBankSms(text, RECEIVED));

describe("parseBankSms", () => {
	describe("India", () => {
		it("reads a UPI debit with the payee as a handle", () => {
			expect(
				read(
					`Rs.450.00 debited from A/c XX${TAIL} on 29-11-26 to VPA acme.store@okbank (UPI Ref No 412345678901). Not you? Call 18001234567`,
				),
			).toEqual({
				amount: 450,
				currency: "INR",
				direction: "debit",
				date: "2026-11-29",
				merchant: "acme store",
				cardTail: TAIL,
			});
		});

		it("reads a card spend and leaves the available balance out", () => {
			const sms = read(
				`INR 1,02,801.86 spent on Credit Card XX${TAIL} at ${SHOP} on 28-Nov-26. Avl Lmt: INR 2,00,000.00`,
			);
			expect(sms).toMatchObject({
				amount: 102801.86,
				currency: "INR",
				direction: "debit",
				date: "2026-11-28",
				merchant: SHOP,
				cardTail: TAIL,
			});
		});

		it('reads a credit, and a "Credit Card" alone is not one', () => {
			expect(
				read(
					`Rs 2,000.00 credited to A/c XX${TAIL} by VPA member.one@okbank on 30-11-26`,
				),
			).toMatchObject({
				amount: 2000,
				direction: "credit",
				merchant: "member one",
			});
			expect(
				read(
					`Your Credit Card XX${TAIL} was used for Rs 500 at ${SHOP}. Not you? Never share your OTP.`,
				),
			).toMatchObject({
				amount: 500,
				direction: "debit",
				merchant: SHOP,
				date: TODAY,
			});
		});
	});

	describe("Israel", () => {
		it("reads a Hebrew card charge with a day and month only", () => {
			expect(
				read(
					`בוצעה עסקה בכרטיס המסתיים ב-${TAIL} בסך 45.90 ש"ח ב-${SHOP} בתאריך 27/11`,
				),
			).toEqual({
				amount: 45.9,
				currency: "ILS",
				direction: "debit",
				date: "2026-11-27",
				merchant: SHOP,
				cardTail: TAIL,
			});
		});

		it("reads a refund with the shekel sign", () => {
			expect(read(`זיכוי בסך ₪120.00 בכרטיס ${TAIL}`)).toMatchObject({
				amount: 120,
				currency: "ILS",
				direction: "credit",
				cardTail: TAIL,
			});
		});
	});

	describe("Africa", () => {
		it("reads a mobile-money transfer and skips the balance and the cost", () => {
			expect(
				read(
					`QAB1CD2EF3 Confirmed. Ksh1,250.00 sent to ${PERSON} 0712345678 on 30/11/26 at 10:15 AM. New WALLET balance is Ksh3,400.00. Transaction cost, Ksh13.00.`,
				),
			).toEqual({
				amount: 1250,
				currency: "KES",
				direction: "debit",
				date: TODAY,
				merchant: PERSON,
				cardTail: null,
			});
		});

		it("reads money received from a person", () => {
			expect(
				read(
					`QAB1CD2EF4 Confirmed. You have received Ksh500.00 from ${PERSON} 0712345678 on 29/11/26`,
				),
			).toMatchObject({
				amount: 500,
				direction: "credit",
				merchant: PERSON,
				date: "2026-11-29",
			});
		});

		it("reads a naira debit alert", () => {
			expect(
				read(
					`Acct: ******${TAIL}\nAmt: NGN5,000.00 DR\nDesc: POS ${SHOP}\nDate: 30-11-2026\nBal: NGN45,000.00`,
				),
			).toMatchObject({
				amount: 5000,
				currency: "NGN",
				cardTail: TAIL,
				date: TODAY,
			});
		});

		it('reads a rand amount glued to its "R"', () => {
			expect(
				read(`Purchase of R250.50 at ${SHOP} with card ${TAIL}`),
			).toMatchObject({
				amount: 250.5,
				currency: "ZAR",
				direction: "debit",
				merchant: SHOP,
			});
		});
	});

	describe("Russian and Kazakh", () => {
		it("reads a purchase with spaced thousands and the payee after the amount", () => {
			expect(
				read(
					`Покупка 1 250,00 ₸ ${SHOP}. Карта *${TAIL}. Доступно 98 750,00 ₸`,
				),
			).toEqual({
				amount: 1250,
				currency: "KZT",
				direction: "debit",
				date: TODAY,
				merchant: SHOP,
				cardTail: TAIL,
			});
		});

		it("reads a top-up", () => {
			expect(
				read(`Зачисление 15 000 тг от ${PERSON}. Баланс 20 000 тг`),
			).toMatchObject({
				amount: 15000,
				currency: "KZT",
				direction: "credit",
				merchant: PERSON,
			});
		});
	});

	describe("what is not a payment", () => {
		it.each([
			[
				"an English code",
				"OTP for txn of Rs 500.00 at ACME Store on card XX0001 is 482913. Valid for 5 mins.",
			],
			[
				"a code first",
				"482913 is your one-time password. Do not share it with anyone.",
			],
			["a Russian code", "Код подтверждения: 4829. Никому не сообщайте его."],
			["a Hebrew code", "קוד אימות: 482913"],
		])("drops %s", (_label, text) => {
			expect(parseBankSms(text, RECEIVED)).toEqual({ ignored: "otp" });
		});

		it("does not take the share warning of a payment for a code", () => {
			expect(
				read(
					"Rs 1234 debited from A/c XX0001. Never share your OTP or PIN with anyone.",
				),
			).toMatchObject({ amount: 1234, direction: "debit" });
		});

		it("keeps a payment that names a code without carrying one", () => {
			expect(
				read(`Rs 500.00 debited via OTP from *${TAIL} at ${SHOP}`),
			).toMatchObject({
				amount: 500,
				cardTail: TAIL,
			});
		});

		it("drops an offer", () => {
			expect(
				parseBankSms(
					"Get a pre-approved loan of Rs 5,00,000. Apply now!",
					RECEIVED,
				),
			).toEqual({
				ignored: "promo",
			});
		});

		it("drops a balance-only message and one with no amount", () => {
			expect(
				parseBankSms(
					"Your a/c XX0001 balance is Rs 10,000.00 as on 30-11-26",
					RECEIVED,
				),
			).toEqual({
				ignored: "no_amount",
			});
			expect(
				parseBankSms("Your card has been blocked. Call us.", RECEIVED),
			).toEqual({
				ignored: "no_amount",
			});
		});
	});

	describe("figures that are not money", () => {
		it("does not read a time, a date or a reference as the amount", () => {
			expect(
				read("Spent 12.50 at ACME Store 30.11.26 14:05 ref 123456789012"),
			).toMatchObject({
				amount: 12.5,
				currency: null,
				date: TODAY,
			});
		});

		it("takes the message day for a date in the future", () => {
			expect(read("Rs 100.00 debited on 15-12-26")).toMatchObject({
				date: TODAY,
			});
		});

		it("takes the amount charged, not its conversion, from a payment abroad", () => {
			expect(
				read(`Spent USD 12.00 (ILS 44.50) at ${SHOP} with card ${TAIL}`),
			).toMatchObject({
				amount: 12,
				currency: "USD",
				merchant: SHOP,
			});
		});

		it("reads a long paste quickly", () => {
			const long = `${"Rs 1,000.00 x ".repeat(300)}debited`;
			const started = Date.now();
			expect(read(long)).toMatchObject({ amount: 1000, direction: "debit" });
			expect(Date.now() - started).toBeLessThan(500);
		});

		it("leaves the direction open when the message gives none", () => {
			expect(read(`Card *${TAIL}: 45.90 ILS ${SHOP}`)).toMatchObject({
				amount: 45.9,
				currency: "ILS",
				direction: null,
				merchant: SHOP,
				cardTail: TAIL,
			});
		});
	});
});

describe("splitSmsBatch", () => {
	it("splits a paste on blank lines and keeps multi-line messages whole", () => {
		const one = "Acct: ******0001\nAmt: NGN5,000.00 DR";
		const two = "Rs.450.00 debited from A/c XX0001";
		expect(splitSmsBatch(`${one}\n\n  \n${two}\n`)).toEqual([one, two]);
	});
});
