# MeroKitab — Engineering & Product Development Roadmap

## Phase 1: Production Launch & Hardening (Month 1)

- **Week 1: Credential Injection & Staging Deployment**
  - Register production merchant accounts for eSewa and Khalti.
  - Set production Supabase Edge Function secrets.
  - Replace AdMob test IDs with production publisher IDs.
- **Week 2: Closed Beta Testing (Kathmandu Valley Universities)**
  - Distribute internal testing build via Google Play Console (Internal Track) and TestFlight to 150 college students (TU, KU, IOE Pulchowk).
  - Monitor crash metrics and UI render timings via Sentry.
- **Week 3: Public Play Store & App Store Submission**
  - Generate release Android App Bundle (`eas build -p android --profile production`).
  - Submit `.aab` to Google Play Store and `.ipa` to Apple App Store.
- **Week 4: Official Launch & Marketing Campaign**
  - Campus ambassador program kickoff across engineering and medical colleges.

---

## Phase 2: Campus Hub & Logistics Optimization (Months 2–3)

- **Campus Meetup Zones:**
  - Introduce designated on-campus pickup spots (e.g. Pulchowk Campus Main Gate, KU Library, TU Central Campus) to eliminate delivery fees for neighboring students.
- **Logistics Courier Integration:**
  - Partner with local Nepali courier logistics API (e.g. Pathao Parcel, Upaya City Cargo, Nepal Post) for automated delivery pickup requests outside Kathmandu Valley.
- **Book Donation & Library Drives:**
  - Allow graduating students to mark books for free donation to underprivileged schools in remote districts.

---

## Phase 3: AI Intelligence & Academic Network (Months 4–6)

- **AI Syllabus Textbook Matcher:**
  - Allow students to upload a photo of their semester syllabus; AI suggests the exact textbooks, reference books, and past exam question banks required.
- **Book Barcode / ISBN Instant Scanner:**
  - Camera-based barcode scanner that auto-populates book metadata in under 2 seconds.
- **Student Peer Tutoring & Study Groups:**
  - Expand chat into student study groups categorized by university course code.
