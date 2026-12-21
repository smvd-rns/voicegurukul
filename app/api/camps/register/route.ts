import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import Razorpay from 'razorpay';
import { query } from '@/lib/db';
import { CampRegistration, Camp, CenterIdtCode } from '@/types';
import { calculateDynamicCampCost, isCampLateFeeActive } from '@/lib/camp-cost';
import { isCampManagerialUser, userHasEligibleRole } from '@/lib/utils/roles';
import { getAuthUserFromCookies } from '@/lib/supabase/admin';
import bcrypt from 'bcryptjs';
import { sendCampDevoteeWelcomeAccountEmail, sendCampTransferPendingPocEmail } from '@/lib/utils/email';
import { getManagerAssignedLocations } from '@/app/dashboard/admin/camps/actions';
import { checkBatchInternalDuplicates, findExistingCampTrackRegistration } from '@/lib/utils/camp-duplicate-check';
import { verifyCampAccommodationCapacity } from '@/lib/utils/camp-capacity';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  isCampEligibleForSpotRegistration,
  getPendingSpotRegistrationForUser,
  markSpotRegistrationUsed,
} from '@/lib/camps/spot-registration';
import { ensureAccommodationCorrectionSchema } from '@/lib/camps/accommodation-correction';

export async function POST(req: NextRequest) {
  let body: any = null;
  try {
    body = await req.json();
    await ensureAccommodationCorrectionSchema();
    const {
      campId,
      entries,
      email,
      totalAmount,
      paymentMethod, // 'RAZORPAY' or 'IDT'
      razorpay_payment_id,
      razorpay_order_id,
      razorpay_signature,
      passcode,
    } = body;
    let deductionSource = body.deductionSource;

    const sessionUser = await getAuthUserFromCookies();

    const rateLimit = await checkRateLimit(req, sessionUser?.id || null, {
      action: 'camp_register',
      limit: 20,
      windowMs: 5 * 60 * 1000,
      blockDurationMs: 5 * 60 * 1000,
    });
    if (rateLimit.blocked) {
      return NextResponse.json({ error: rateLimit.message || 'Too many registration requests. Please try again shortly.' }, { status: 429 });
    }

    if (!campId || !Array.isArray(entries) || entries.length === 0) {
      return NextResponse.json({ error: 'Valid camp ID and participant entries are required' }, { status: 400 });
    }

    // 1. Fetch Camp to verify configuration & payment authorization
    const campRes = await query('SELECT * FROM camps WHERE id = $1', [campId]);
    if (campRes.rows.length === 0) {
      return NextResponse.json({ error: 'Camp event not found' }, { status: 404 });
    }
    const camp = campRes.rows[0];

    // Enforce Active Status or Valid Spot Registration Invite
    const now = new Date();
    const isNormallyClosed =
      camp.status !== 'active' ||
      (camp.registration_start_date && now < new Date(camp.registration_start_date)) ||
      (camp.registration_deadline && now > new Date(camp.registration_deadline));

    let spotInvite = null;
    if (isNormallyClosed) {
      const spotCheck = isCampEligibleForSpotRegistration(camp);
      if (spotCheck.eligible && sessionUser?.id) {
        spotInvite = await getPendingSpotRegistrationForUser(query, campId, sessionUser.id);
      }

      if (!spotInvite) {
        if (camp.status !== 'active') {
          return NextResponse.json({
            error: `Registrations are closed for this camp (Status: ${camp.status.toUpperCase()}). New registrations cannot be accepted.`
          }, { status: 400 });
        }
        if (camp.registration_start_date && now < new Date(camp.registration_start_date)) {
          return NextResponse.json({
            error: `Registrations for "${camp.title}" open on ${new Date(camp.registration_start_date).toLocaleDateString('en-IN')}. New registrations cannot be accepted yet.`
          }, { status: 400 });
        }
        return NextResponse.json({
          error: `Registrations for "${camp.title}" closed on ${new Date(camp.registration_deadline).toLocaleDateString('en-IN')}. The deadline has passed.`
        }, { status: 400 });
      }

      // Spot registration strictly permits single-user self registration (no bulk, even for managers)
      if (entries.length > 1) {
        return NextResponse.json({
          error: 'Bulk registration is not permitted during Spot Registration. Only the invited user can register individually.'
        }, { status: 403 });
      }
      const singleEmail = (entries[0]?.email || email || body.email || '').trim().toLowerCase();
      if (singleEmail && singleEmail !== spotInvite.email.trim().toLowerCase()) {
        return NextResponse.json({
          error: `Spot registration is only permitted for the invited email (${spotInvite.email}).`
        }, { status: 403 });
      }
    }

    // 1.5 Enforce Student single-registration restriction
    if (entries.length > 1) {
      const resolvedUserId = sessionUser?.id;
      if (!resolvedUserId) {
        return NextResponse.json({
          error: 'Registering multiple attendees is restricted to center managers. Please log in to your account.'
        }, { status: 403 });
      }
      const uRes = await query('SELECT role FROM users WHERE id = $1', [resolvedUserId]);
      if (uRes.rows.length === 0 || !isCampManagerialUser(uRes.rows[0].role, camp.payment_config?.allowed_managerial_roles)) {
        return NextResponse.json({
          error: 'Student accounts can only register for themselves (1 attendee maximum). Registering multiple attendees is restricted to center managers.'
        }, { status: 403 });
      }
    }

    // 1.8 Enforce Uniqueness by Camp Event + Camp Track:
    // A devotee can register for multiple different tracks (e.g., 'Nistha' and later 'Royal') in the same camp,
    // but cannot register for the SAME track in this camp more than once.
    //
    // A. Reject internal duplicates within the submitted batch
    const batchCheck = checkBatchInternalDuplicates(entries);
    if (batchCheck.hasDuplicate) {
      if (paymentMethod === 'RAZORPAY' && razorpay_payment_id) {
        console.warn(`[Camp Register] Batch duplicate warning: ${batchCheck.errorMessage}, but payment ${razorpay_payment_id} was already completed. Permitting pass creation with audit note.`);
      } else {
        return NextResponse.json({
          error: batchCheck.errorMessage
        }, { status: 400 });
      }
    }

    for (const entry of entries) {
      const entryName = entry.participant_name || entry.participantName || entry.poc_name || 'Participant';
      const entryTrack = (entry.camp_track || entry.campTrack || '').trim();
      const entryEmail = (entry.email || email || body.email || '').trim().toLowerCase();
      const rawPhone = String(entry.whatsapp || entry.phone || body.whatsapp || body.phone || '');
      const entryPhone = rawPhone.replace(/[^0-9]/g, '').slice(-10);

      if (entryTrack) {
        // B. Check against database for existing active registrations
        const existingReg = await findExistingCampTrackRegistration(
          query,
          campId,
          entryTrack,
          entryName,
          entryEmail,
          entryPhone
        );

        if (existingReg) {
          // Post-payment fail-safe: If online payment was already completed on Razorpay, never drop the paid transaction
          if (paymentMethod === 'RAZORPAY' && razorpay_payment_id) {
            console.warn(`[Camp Register] Duplicate detected post-payment: devotee "${entryName}" on track "${entryTrack}", but payment ${razorpay_payment_id} was already completed on gateway. Creating pass with audit note.`);
            entry._duplicateWarning = `Duplicate track warning: participant "${entryName}" matched existing registration (${existingReg.id}) for track "${entryTrack}". Pass granted under completed online payment ${razorpay_payment_id}.`;
          } else {
            return NextResponse.json({
              error: `"${entryName}" is already registered for track "${entryTrack}" in this camp. Duplicate registration rejected.`
            }, { status: 400 });
          }
        }

        // C. Enforce sub-camp minimum rounds requirement
        const trackFees = camp.special_waivers?.track_fees || [];
        const trackFeeObj = trackFees.find((tf: any) => tf.track?.toLowerCase() === entryTrack.toLowerCase());
        const requiredMinRounds = trackFeeObj?.min_rounds ? Number(trackFeeObj.min_rounds) : 0;
        const entryRoundsNum = entry.rounds !== undefined && entry.rounds !== null && entry.rounds !== '' ? Number(entry.rounds) : 0;
        if (requiredMinRounds > 0 && entryRoundsNum < requiredMinRounds) {
          if (paymentMethod === 'RAZORPAY' && razorpay_payment_id) {
            console.warn(`[Camp Register] Rounds mismatch: participant "${entryName}" has ${entryRoundsNum} rounds, requires ${requiredMinRounds}, but payment ${razorpay_payment_id} was already completed. Permitting pass creation with audit note.`);
            entry._roundsWarning = `Chanting rounds warning: requires ${requiredMinRounds} rounds, participant has ${entryRoundsNum}. Pass granted under completed payment ${razorpay_payment_id}.`;
          } else {
            return NextResponse.json({
              error: `Participant "${entryName}" does not meet the chanting requirement for "${entryTrack}". Minimum ${requiredMinRounds} rounds required (Participant has ${entryRoundsNum} rounds).`
            }, { status: 400 });
          }
        }

        // C2. Enforce sub-camp role restriction
        if (trackFeeObj?.applicable_roles && Array.isArray(trackFeeObj.applicable_roles) && trackFeeObj.applicable_roles.length > 0) {
          let userRole = entry.role;
          let userRoyal = entry.royalMember !== undefined ? entry.royalMember : entry.royal_member;

          if (!userRole || userRoyal === undefined) {
            const userLookupParams: any[] = [];
            const userLookupConds: string[] = [];
            if (entryEmail) {
              userLookupParams.push(entryEmail);
              userLookupConds.push(`LOWER(email) = $${userLookupParams.length}`);
            }
            if (entryPhone) {
              userLookupParams.push(entryPhone);
              userLookupConds.push(`RIGHT(phone, 10) = $${userLookupParams.length}`);
            }
            if (userLookupConds.length > 0) {
              const uRes = await query(
                `SELECT role, royal_member, hierarchy FROM users WHERE ${userLookupConds.join(' OR ')} LIMIT 1`,
                userLookupParams
              );
              if (uRes.rows.length > 0) {
                const u = uRes.rows[0];
                if (!userRole) userRole = u.role;
                if (userRoyal === undefined) {
                  userRoyal = Boolean(
                    u.royal_member === 'yes' ||
                    u.royal_member === true ||
                    u.hierarchy?.royalMember === 'yes' ||
                    u.hierarchy?.royalMember === true ||
                    u.hierarchy?.royal_member === 'yes' ||
                    u.hierarchy?.royal_member === true
                  );
                }
              }
            }
          }

          const hasAccess = userHasEligibleRole(userRole, userRoyal, trackFeeObj.applicable_roles);
          if (!hasAccess) {
            // Post-payment fail-safe: If online payment was already completed on Razorpay, never drop the paid transaction
            if (paymentMethod === 'RAZORPAY' && razorpay_payment_id) {
              console.warn(`[Camp Register] Role mismatch: participant "${entryName}" on track "${entryTrack}", but payment ${razorpay_payment_id} was already completed. Permitting pass creation with audit note.`);
              entry._roleWarning = `Role restriction warning: sub-camp "${entryTrack}" requires (${trackFeeObj.applicable_roles.join(', ')}). Devotee lacks role. Pass granted under completed payment ${razorpay_payment_id}.`;
            } else {
              return NextResponse.json({
                error: `The "${entryTrack}" sub-camp is restricted to specific roles (${trackFeeObj.applicable_roles.join(', ')}). Participant "${entryName}" does not have an eligible role.`
              }, { status: 403 });
            }
          }
        }

        // D. Enforce Center-Based Registration Restriction
        const eligibleCenters: string[] = Array.isArray(camp.eligible_centers) ? camp.eligible_centers : [];
        if (eligibleCenters.length > 0) {
          const entryCenter = String(entry.voice_name || entry.voiceName || entry.center || '').trim();
          const isMatch = eligibleCenters.some((c) =>
            c.trim().toLowerCase() === entryCenter.toLowerCase() ||
            entryCenter.toLowerCase().includes(c.trim().toLowerCase()) ||
            c.trim().toLowerCase().includes(entryCenter.toLowerCase())
          );
          if (!isMatch) {
            if (paymentMethod === 'RAZORPAY' && razorpay_payment_id) {
              console.warn(`[Camp Register] Center mismatch: participant "${entryName}" ("${entryCenter}"), but payment ${razorpay_payment_id} was already completed. Permitting pass creation with audit note.`);
              entry._centerWarning = `Center mismatch warning: center "${entryCenter}" not in eligible centers (${eligibleCenters.join(', ')}). Pass granted under completed payment ${razorpay_payment_id}.`;
            } else {
              return NextResponse.json({
                error: `Registration for "${camp.title}" is restricted to devotees from: ${eligibleCenters.join(', ')}. Participant "${entryName}" has center "${entryCenter || 'Unspecified'}" which is not eligible.`
              }, { status: 403 });
            }
          }
        }
      }
    }

    // 1.9 Server-side CV Floor Accommodation Capacity Check for non-Razorpay submissions (IDT / ITT / Coupon)
    if (paymentMethod !== 'RAZORPAY') {
      const capacityCheck = await verifyCampAccommodationCapacity(query, camp, entries);
      if (!capacityCheck.ok) {
        return NextResponse.json({ error: capacityCheck.error }, { status: 400 });
      }
    }

    // 2. Validate coupon code if applied
    let matchedCoupon: any = null;
    if (body.couponCode) {
      const coupons: any[] = camp.special_waivers?.coupons || [];
      const cleanCode = String(body.couponCode).trim().toUpperCase();
      matchedCoupon = coupons.find((c) => String(c.code).trim().toUpperCase() === cleanCode);
      if (!matchedCoupon) {
        return NextResponse.json({ error: `Promo code "${cleanCode}" is invalid or expired.` }, { status: 400 });
      }
      if (matchedCoupon.max_uses && (Number(matchedCoupon.used_count) || 0) >= matchedCoupon.max_uses) {
        return NextResponse.json({
          error: `Promo code "${cleanCode}" has reached its maximum usage limit of ${matchedCoupon.max_uses} users.`
        }, { status: 400 });
      }
    }

    // 2.5 Recalculate true cost on the server to prevent client-side price tampering
    const isLate = isCampLateFeeActive(camp, now);

    let serverBaseTotal = 0;
    const computedEntryCosts = entries.map((entry: any) => {
      const cost = calculateDynamicCampCost(camp, {
        firstMealDate: entry.first_meal_date || entry.firstMealDate || '',
        firstMealType: entry.first_meal_type || entry.firstMealType || 'Breakfast',
        lastMealDate: entry.last_meal_date || entry.lastMealDate || '',
        lastMealType: entry.last_meal_type || entry.lastMealType || 'Dinner',
        accommodation: entry.accommodation || 'No',
        participantType: entry.participant_type || entry.participantType || 'Camp Participant',
        campTrack: entry.camp_track || entry.campTrack
      }, isLate);
      serverBaseTotal += cost.totalCost;
      return cost;
    });

    let serverDiscount = 0;
    if (matchedCoupon && serverBaseTotal > 0) {
      if (matchedCoupon.discount_type === 'PERCENT') {
        serverDiscount = Math.round((serverBaseTotal * Number(matchedCoupon.discount_value)) / 100);
      } else {
        serverDiscount = Math.min(serverBaseTotal, Number(matchedCoupon.discount_value));
      }
    }
    const serverFinalTotal = Math.max(0, serverBaseTotal - serverDiscount);

    // 3. Payment Verification & Anti-Tampering Checks
    if (paymentMethod === 'RAZORPAY') {
      if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
        return NextResponse.json({ error: 'Missing online payment details' }, { status: 400 });
      }

      // Anti-Replay Check: Ensure this transaction ID has not already been used
      const dupCheck = await query(
        'SELECT id FROM camp_registrations WHERE payment_id = $1 LIMIT 1',
        [razorpay_payment_id]
      );
      if (dupCheck.rows.length > 0) {
        return NextResponse.json({
          error: 'This payment transaction ID has already been registered. Duplicate submission rejected.'
        }, { status: 400 });
      }

      const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keySecret) {
        return NextResponse.json({ error: 'Gateway configuration missing' }, { status: 500 });
      }

      const generatedSignature = crypto
        .createHmac('sha256', keySecret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');

      if (generatedSignature !== razorpay_signature) {
        return NextResponse.json({ error: 'Invalid payment signature verification failed' }, { status: 400 });
      }

      // Security check: Verify actual amount paid on Razorpay to prevent underpayment / ₹1 order tampering
      if (keyId) {
        try {
          const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
          const payment = await razorpay.payments.fetch(razorpay_payment_id);

          if (payment.order_id && payment.order_id !== razorpay_order_id) {
            return NextResponse.json({ error: 'Order ID mismatch for this payment ID' }, { status: 400 });
          }

          if (payment.status !== 'captured' && payment.status !== 'authorized') {
            return NextResponse.json({ error: `Payment is not captured or authorized (Status: ${payment.status}). Registration rejected.` }, { status: 400 });
          }

          const surchargePercent = Number(camp.payment_config?.surcharge_percent || 0);
          const surchargeAmount = surchargePercent > 0 ? Math.round((serverFinalTotal * surchargePercent) / 100) : 0;
          const expectedTotalWithSurcharge = serverFinalTotal + surchargeAmount;
          const expectedPaise = Math.round(expectedTotalWithSurcharge * 100);
          const paidPaise = Number(payment.amount) || 0;

          // Strict Anti-Tampering Check: Payment must match server-calculated required amount (allowing ₹1 tolerance for rounding)
          if (paidPaise < expectedPaise - 100) {
            return NextResponse.json({
              error: `Payment amount discrepancy: Received ₹${(paidPaise / 100).toFixed(2)}, but ₹${expectedTotalWithSurcharge.toFixed(2)} is required. Registration rejected.`
            }, { status: 400 });
          }
        } catch (gatewayErr: any) {
          console.error('Failed to verify payment with Razorpay:', gatewayErr);
          return NextResponse.json({ error: 'Payment verification failed with gateway' }, { status: 400 });
        }
      }
    } else if (paymentMethod === 'IDT') {
      if (!passcode) {
        return NextResponse.json({ error: 'IDT authorization passcode is required' }, { status: 400 });
      }

      const cleanInputCode = String(passcode).trim();
      const centerCodes: CenterIdtCode[] = camp.payment_config?.center_idt_codes || [];
      const matchedCenterCode = centerCodes.find(
        (c) => c.code && c.code.trim().toLowerCase() === cleanInputCode.toLowerCase()
      );

      if (matchedCenterCode) {
        // Cross-verification: verify WHO is entering this code strictly via session
        const callerUserId = sessionUser?.id;

        if (!callerUserId) {
          return NextResponse.json({
            error: 'IDT Payment requires an authenticated center manager account. Please log in before proceeding.'
          }, { status: 403 });
        }

        const userRes = await query(
          'SELECT id, name, email, role, center, current_center, other_center FROM users WHERE id = $1',
          [callerUserId]
        );

        if (userRes.rows.length === 0) {
          return NextResponse.json({ error: 'Caller user account not found.' }, { status: 403 });
        }

        const u = userRes.rows[0];
        const userRoles: number[] = (Array.isArray(u.role) ? u.role : [u.role])
          .map((r: any) => Number(r))
          .filter((r: number) => !isNaN(r));

        const isSuperAdmin = userRoles.includes(8);

        if (!isSuperAdmin) {
          // Collect all strictly assigned leadership locations (temples and centers) for this manager.
          // Note: Personal devotee home/living center (users.center) is NOT included because IDT
          // deduction authority is tied strictly to managerial leadership allocations.
          const userCenters = new Set<string>();

          try {
            const assignedLoc = await getManagerAssignedLocations(callerUserId, userRoles);
            (assignedLoc.assignedTempleNames || []).forEach(tn => { if (tn) userCenters.add(tn.trim()); });
            (assignedLoc.assignedCenterNames || []).forEach(cn => { if (cn) userCenters.add(cn.trim()); });
            (assignedLoc.directlyAssignedCenterNames || []).forEach(cn => { if (cn) userCenters.add(cn.trim()); });
          } catch (locErr) {
            console.warn('getManagerAssignedLocations error in IDT check:', locErr);
          }

          try {
            const tAlloc = await query(
              `SELECT name FROM temples 
               WHERE managing_director_id = $1 
                  OR director_id = $1 
                  OR central_voice_manager_id = $1 
                  OR yp_id = $1`,
              [callerUserId]
            );
            tAlloc.rows.forEach(r => { if (r.name) userCenters.add(r.name.trim()); });
          } catch (tErr) {
            console.warn('Temple allocation lookup error in IDT check:', tErr);
          }

          try {
            const cAlloc = await query(
              `SELECT name, temple_name FROM centers 
               WHERE project_manager_id = $1 
                  OR project_advisor_id = $1 
                  OR acting_manager_id = $1 
                  OR oc_id = $1 
                  OR care_giver_id = $1 
                  OR youth_preacher_id = $1 
                  OR internal_manager_id = $1 
                  OR preaching_coordinator_id = $1 
                  OR $1 = ANY(preaching_coordinator_ids)
                  OR accountant_id = $1 
                  OR kitchen_head_id = $1 
                  OR study_in_charge_id = $1 
                  OR event_admin_id = $1
                  OR $1 = ANY(grihstha_counselor_ids)
                  OR $1 = ANY(easy_incharge_ids)
                  OR $1 = ANY(prerna_incharge_ids)`,
              [callerUserId]
            );
            cAlloc.rows.forEach(r => {
              if (r.name) userCenters.add(r.name.trim());
              if (r.temple_name) userCenters.add(r.temple_name.trim());
            });
          } catch (allocErr) {
            console.warn('Center allocation lookup error in IDT check:', allocErr);
          }

          try {
            const ucRes = await query(
              `SELECT c.name, c.temple_name FROM user_centers uc JOIN centers c ON uc.center_id = c.id WHERE uc.user_id = $1`,
              [callerUserId]
            );
            ucRes.rows.forEach(r => {
              if (r.name) userCenters.add(r.name.trim());
              if (r.temple_name) userCenters.add(r.temple_name.trim());
            });
          } catch (ucErr) {
            console.warn('user_centers lookup error in IDT check:', ucErr);
          }

          // Strict normalized matching helper: verifies exact names, normalized names, and parentheses acronyms
          const matchesLocation = (assignedLocName: string, targetCenterName: string): boolean => {
            const a = assignedLocName.trim().toLowerCase();
            const b = targetCenterName.trim().toLowerCase();
            if (a === b) return true;

            const normalize = (str: string) =>
              str
                .toLowerCase()
                .replace(/\b(temple|center|voice|dept|department|iskcon)\b/g, '')
                .replace(/[^a-z0-9]/g, '')
                .trim();

            const aNorm = normalize(a);
            const bNorm = normalize(b);
            if (aNorm && bNorm && aNorm === bNorm) return true;

            // Extract acronym / abbreviation inside parentheses e.g. "Govindas Girls Department (GGD)" -> "ggd"
            const extractParen = (str: string) => {
              const m = str.match(/\(([^)]+)\)/);
              return m ? normalize(m[1]) : '';
            };
            const aParen = extractParen(a);
            const bParen = extractParen(b);

            if (aParen && (aParen === bNorm || aParen === aNorm)) return true;
            if (bParen && (bParen === aNorm || bParen === bNorm)) return true;

            return false;
          };

          const isAuthorized = Array.from(userCenters).some((uc) =>
            matchesLocation(uc, matchedCenterCode.center_name)
          );

          if (!isAuthorized) {
            const userCenterList = Array.from(userCenters).filter(Boolean);
            const userCenterDisplay = userCenterList.length > 0
              ? userCenterList.map(c => c.toUpperCase()).join(', ')
              : 'Unassigned Location';

            return NextResponse.json({
              error: `Cross-verification failed: IDT Authorization Code "${cleanInputCode}" is generated exclusively for "${matchedCenterCode.center_name}". Your account is assigned to "${userCenterDisplay}". Only the code generated for your assigned center can be used.`
            }, { status: 403 });
          }
        }

        // Auto-assign the verified center name as deduction source
        deductionSource = matchedCenterCode.center_name;
      } else {
        // Code is not matched in center-specific codes
        if (centerCodes.length > 0) {
          return NextResponse.json({
            error: `Invalid IDT Passcode "${cleanInputCode}". Please enter the specific IDT authorization code generated for your center.`
          }, { status: 403 });
        }

        // Fallback for legacy camps without center-specific codes
        if (!deductionSource) {
          return NextResponse.json({ error: 'Both deduction source VOICE and passcode are required for IDT' }, { status: 400 });
        }

        const allowedPasscodes: string[] = camp.payment_config?.idt_passcodes || [];
        const isValidPasscode = allowedPasscodes.some(
          (code) => String(code).trim().toLowerCase() === cleanInputCode.toLowerCase()
        );

        if (!isValidPasscode) {
          return NextResponse.json({ error: 'Invalid IDT Authorization Key. Please contact Central VOICE.' }, { status: 403 });
        }
      }
    } else if (paymentMethod === 'INTER_TEMPLE_TRANSFER' || paymentMethod === 'ITT') {
      if (!sessionUser?.id) {
        return NextResponse.json({
          error: 'ISKCON to ISKCON Transfer requires a logged-in account. Please sign in and try again.'
        }, { status: 401 });
      }
      if (serverFinalTotal < 10000) {
        return NextResponse.json({
          error: 'ISKCON to ISKCON Transfer is only available for payments of ₹10,000 and above.'
        }, { status: 400 });
      }
      const screenshot = String(body.payment_screenshot_url || body.paymentScreenshotUrl || '').trim();
      const ref = String(body.transaction_ref || body.transactionRef || '').trim();
      if (!screenshot || (!screenshot.startsWith('https://') && !screenshot.startsWith('/'))) {
        return NextResponse.json({ error: 'Valid payment screenshot proof URL is required for ISKCON to ISKCON Transfer' }, { status: 400 });
      }
      if (!ref || ref.length < 4) {
        return NextResponse.json({ error: 'Valid Transaction Reference / UTR number is required for ISKCON to ISKCON Transfer' }, { status: 400 });
      }
      const dupRefCheck = await query(
        `SELECT id FROM camp_registrations
         WHERE camp_id = $1
           AND LOWER(TRIM(transaction_ref)) = LOWER(TRIM($2))
           AND is_cancelled IS NOT TRUE
           AND payment_status NOT IN ('rejected', 'failed')
         LIMIT 1`,
        [campId, ref]
      );
      if (dupRefCheck.rows.length > 0) {
        return NextResponse.json({
          error: `Transaction Reference / UTR "${ref}" has already been submitted for this camp. Duplicate UTR submissions are not allowed.`
        }, { status: 400 });
      }
    } else if (paymentMethod === 'COUPON' || paymentMethod === 'ROLE_WAIVER' || paymentMethod === 'FREE') {
      if (paymentMethod === 'COUPON' && !matchedCoupon) {
        return NextResponse.json({ error: 'Valid coupon code is required for coupon-based registration.' }, { status: 400 });
      }

      // Security Check: If server-calculated cost is greater than 0, reject free registration!
      if (serverFinalTotal > 0) {
        return NextResponse.json({
          error: `Payment bypass rejected: This registration requires payment of ₹${serverFinalTotal.toLocaleString('en-IN')}. Free/waiver registration is not permitted without a 100% waiver or coupon.`
        }, { status: 403 });
      }
    } else {
      return NextResponse.json({ error: 'Unsupported payment method' }, { status: 400 });
    }

    // 3. Resolve logged-in manager's assigned center & temple, with personal profile fallback
    const resolvedCallerId = sessionUser?.id;
    let managerAssignedCenter = '';
    let managerAssignedTemple = '';
    let managerCurrentTemple = 'ISKCON NVCC • PUNE';
    let managerCurrentCenter = 'Central VOICE';

    if (resolvedCallerId) {
      try {
        const callerRes = await query(
          `SELECT role, current_center, center, other_center, current_temple, parent_temple, other_temple, hierarchy FROM users WHERE id = $1`,
          [resolvedCallerId]
        );
        if (callerRes.rows.length > 0) {
          const c = callerRes.rows[0];
          const rawRole = c.role;
          const callerRoles = (Array.isArray(rawRole) ? rawRole : [rawRole])
            .map((r: any) => Number(r))
            .filter((r: number) => !isNaN(r));

          // Priority 1: Check assigned center and assigned temple allocations
          try {
            const assignedLoc = await getManagerAssignedLocations(resolvedCallerId, callerRoles);
            if (assignedLoc.assignedCenterNames && assignedLoc.assignedCenterNames.length > 0) {
              managerAssignedCenter = assignedLoc.assignedCenterNames[0].trim();
            }
            if (assignedLoc.assignedTempleNames && assignedLoc.assignedTempleNames.length > 0) {
              managerAssignedTemple = assignedLoc.assignedTempleNames[0].trim();
            }
          } catch (locErr) {
            console.warn('Error getting manager assigned locations in register route:', locErr);
          }

          // Priority 2: Fallback to personal profile locations if not assigned
          const curT = (c.current_temple || c.hierarchy?.currentTemple || '').trim();
          const othT = (c.other_temple || c.hierarchy?.otherTemple || '').trim();
          const parT = (c.parent_temple || c.hierarchy?.parentTemple || '').trim();
          if (curT && curT.toLowerCase() !== 'none') {
            managerCurrentTemple = curT.toLowerCase() === 'other' ? (othT || 'Other') : curT;
          } else if (parT && parT.toLowerCase() !== 'none') {
            managerCurrentTemple = parT.toLowerCase() === 'other' ? (othT || 'Other') : parT;
          }

          const curC = (c.current_center || c.hierarchy?.currentCenter || '').trim();
          const othC = (c.other_center || c.hierarchy?.otherCenter || '').trim();
          const cenC = (c.center || c.hierarchy?.center || '').trim();
          if (curC && curC.toLowerCase() !== 'none') {
            managerCurrentCenter = curC.toLowerCase() === 'other' ? (othC || 'Other') : curC;
          } else if (cenC && cenC.toLowerCase() !== 'none') {
            managerCurrentCenter = cenC.toLowerCase() === 'other' ? (othC || 'Other') : cenC;
          }
        }
      } catch (err) {
        console.warn('Could not resolve manager current temple/center:', err);
      }
    }

    // 3.1 Insert all devotee entries in batch with a shared group_id
    const groupId = `GRP_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const insertedRecords: any[] = [];
    const isItt = paymentMethod === 'INTER_TEMPLE_TRANSFER' || paymentMethod === 'ITT';
    const isIdt = paymentMethod === 'IDT';
    const isPendingVerification = isItt || isIdt;
    // Both ITT and IDT go to 'processing' (pending administrative verification)
    const paymentStatus = isPendingVerification ? 'processing' : 'completed';
    const screenshotUrl = body.payment_screenshot_url || body.paymentScreenshotUrl || null;
    const transactionRef = body.transaction_ref || body.transactionRef || null;
    const transactionDate = body.transaction_date || body.transactionDate || null;
    const submittedByUserId = sessionUser?.id || null;
    const submittedByEmail = (sessionUser?.email || body.email || email || '').trim().toLowerCase() || null;

    try {
      await query(`
        ALTER TABLE camp_registrations
          ADD COLUMN IF NOT EXISTS submitted_by_user_id TEXT,
          ADD COLUMN IF NOT EXISTS submitted_by_email TEXT
      `);
    } catch {
      // ignore schema check warning
    }

    for (const entry of entries) {
      const entryPocName = entry.poc_name || entry.pocName || body.pocName || body.poc_name || 'Participant';
      const entryPocContact = entry.poc_contact || entry.pocContact || body.pocContact || body.poc_contact || entry.whatsapp || '';
      const entryEmail = (entry.email || email || body.email || '').trim().toLowerCase();
      const entryParticipantName = entry.participant_name || entry.participantName || entryPocName;
      const entryWhatsapp = entry.whatsapp || entry.phone || entryPocContact;
      let entryParentTemple = entry.current_temple || entry.currentTemple || entry.parent_temple || entry.parentTemple || managerCurrentTemple || null;
      let entryVoiceName = entry.current_center || entry.currentCenter || entry.voice_name || entry.voiceName || managerCurrentCenter || null;
      let entryCounselorName = entry.counselor_name || entry.counselorName || null;
      const entryOtherCounselor = (entry.other_counselor || entry.otherCounselor || '').trim();
      if ((!entryCounselorName || entryCounselorName === 'Other') && entryOtherCounselor) {
        entryCounselorName = entryOtherCounselor;
      }

      // Ensure historical audit immutability: Snapshot devotee's current center, temple, and counselor at registration time
      const needsCenter = !entryVoiceName || entryVoiceName.toLowerCase() === 'none';
      const needsTemple = !entryParentTemple || entryParentTemple.toLowerCase() === 'none';
      if (needsCenter || needsTemple || !entryCounselorName) {
        try {
          const userLookup = await query(
            `SELECT current_center, center, other_center, current_temple, parent_temple, other_temple, brahmachari_counselor, grihastha_counselor, hierarchy 
             FROM users 
             WHERE (email IS NOT NULL AND email <> '' AND LOWER(email) = LOWER($1))
                OR (phone IS NOT NULL AND phone <> '' AND (RIGHT(phone, 10) = RIGHT($2, 10)))
             LIMIT 1`,
            [entryEmail, entryWhatsapp]
          );
          if (userLookup.rows.length > 0) {
            const u = userLookup.rows[0];
            if (needsCenter) {
              const cur = (u.current_center || '').trim();
              const oth = (u.other_center || '').trim();
              const cen = (u.center || '').trim();
              if (cur && cur.toLowerCase() !== 'none') {
                entryVoiceName = cur.toLowerCase() === 'other' ? (oth || 'Other') : cur;
              } else if (cen && cen.toLowerCase() !== 'none') {
                entryVoiceName = cen.toLowerCase() === 'other' ? (oth || 'Other') : cen;
              } else if (u.hierarchy?.currentCenter) {
                entryVoiceName = u.hierarchy.currentCenter;
              } else if (u.hierarchy?.center) {
                entryVoiceName = u.hierarchy.center;
              }
            }
            if (needsTemple) {
              const curT = (u.current_temple || '').trim();
              const parT = (u.parent_temple || '').trim();
              const othT = (u.other_temple || '').trim();
              if (curT && curT.toLowerCase() !== 'none') {
                entryParentTemple = curT.toLowerCase() === 'other' ? (othT || 'Other') : curT;
              } else if (parT && parT.toLowerCase() !== 'none') {
                entryParentTemple = parT.toLowerCase() === 'other' ? (othT || 'Other') : parT;
              } else if (u.hierarchy?.parentTemple) {
                entryParentTemple = u.hierarchy.parentTemple;
              }
            }
            if (!entryCounselorName) {
              entryCounselorName = u.brahmachari_counselor || u.grihastha_counselor || u.hierarchy?.brahmachariCounselor || null;
            }
          }
        } catch (e) {
          console.warn('Could not auto-snapshot user center/temple at registration:', e);
        }
      }

      // Per user explicit requirement:
      // When a center manager registers users, use their assigned center & temple (e.g. Test Center & Test Temple)
      // Parent center & temple strictly equal the assigned location
      const resolvedTemple = (
        entry.assigned_temple ||
        entry.current_temple ||
        entry.currentTemple ||
        managerAssignedTemple ||
        managerCurrentTemple ||
        entryParentTemple ||
        'ISKCON NVCC • PUNE'
      ).trim();

      const resolvedCenter = (
        entry.assigned_center ||
        entry.current_center ||
        entry.currentCenter ||
        entry.voice_name ||
        entry.voiceName ||
        managerAssignedCenter ||
        managerCurrentCenter ||
        'Central VOICE'
      ).trim();

      const entryCurrentCenter = resolvedCenter;
      const entryCurrentTemple = resolvedTemple;
      entryVoiceName = resolvedCenter;
      entryParentTemple = resolvedTemple;

      const entryGender = entry.gender || 'Male - Bachelor';
      const entryAge = entry.age ? Number(entry.age) : null;
      const entryMarriedYear = (entry.married_since_year || entry.marriedSinceYear) ? Number(entry.married_since_year || entry.marriedSinceYear) : null;
      const entryCampTrack = entry.camp_track || entry.campTrack || 'GS Camp - 1st Timer';
      const entryParticipantType = entry.participant_type || entry.participantType || 'Camp Participant';
      const entryFirstMealDate = String(entry.first_meal_date || entry.firstMealDate || '');
      const entryFirstMealType = entry.first_meal_type || entry.firstMealType || 'Breakfast';
      const entryLastMealDate = String(entry.last_meal_date || entry.lastMealDate || '');
      const entryLastMealType = entry.last_meal_type || entry.lastMealType || 'Dinner';
      const entryDinnerType = entry.dinner_type || entry.dinnerType || 'Dinner Meal';
      const entryAccommodation = entry.accommodation || 'No';
      const costResult = computedEntryCosts[entries.indexOf(entry)] || {
        mealCost: 0,
        accCost: 0,
        acCost: 0,
        lateFee: 0,
        entryCost: 0,
        totalCost: 0
      };
      const entryMealCost = costResult.mealCost;
      const entryAccCost = costResult.accCost;
      const entryAcCost = costResult.acCost;
      const entryLateFee = costResult.lateFee;
      const entryEntryCost = costResult.entryCost;
      const entryTotalCost = costResult.totalCost;

      const cleanCouponCode = body.couponCode ? String(body.couponCode).trim().toUpperCase() : null;
      let entryDiscountAmount = 0;
      if (paymentMethod === 'COUPON' || paymentMethod === 'ROLE_WAIVER' || paymentMethod === 'FREE') {
        entryDiscountAmount = entryTotalCost;
      } else if (serverDiscount > 0) {
        entryDiscountAmount = Math.round(serverDiscount / entries.length);
      }

      const sql = `
        INSERT INTO camp_registrations (
          camp_id, group_id, poc_name, poc_contact, email,
          parent_temple, voice_name, current_temple, current_center,
          participant_name, whatsapp, counselor_name,
          gender, age, married_since_year, camp_track, participant_type,
          first_meal_date, first_meal_type, last_meal_date, last_meal_type,
          dinner_type, accommodation,
          meal_cost, acc_cost, ac_cost, late_fee, entry_cost, total_cost,
          discount_amount, coupon_code,
          payment_method, payment_status, payment_id, order_id, deduction_source, passcode,
          payment_screenshot_url, transaction_ref, transaction_date,
          is_waiting_list, hotel_receipt_url, hotel_name,
          verified_at, verified_by,
          submitted_by_user_id, submitted_by_email,
          is_spot_registration, spot_invited_by, spot_registration_id,
          accommodation_status, original_paid_amount
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9,
          $10, $11, $12,
          $13, $14, $15, $16, $17,
          $18, $19, $20, $21,
          $22, $23,
          $24, $25, $26, $27, $28, $29,
          $30, $31,
          $32, $33, $34, $35, $36, $37,
          $38, $39, $40,
          $41, $42, $43,
          $44, $45,
          $46, $47,
          $48, $49, $50,
          $51, $52
        ) RETURNING *
      `;

      const values = [
        campId,
        groupId,
        entryPocName,
        entryPocContact,
        entryEmail,
        entryParentTemple,
        entryVoiceName,
        entryCurrentTemple,
        entryCurrentCenter,
        entryParticipantName,
        entryWhatsapp,
        entryCounselorName,
        entryGender,
        entryAge,
        entryMarriedYear,
        entryCampTrack,
        entryParticipantType,
        entryFirstMealDate,
        entryFirstMealType,
        entryLastMealDate,
        entryLastMealType,
        entryDinnerType,
        entryAccommodation,
        entryMealCost,
        entryAccCost,
        entryAcCost,
        entryLateFee,
        entryEntryCost,
        entryTotalCost,
        entryDiscountAmount,
        cleanCouponCode,
        paymentMethod,
        paymentStatus,
        paymentMethod === 'RAZORPAY' ? razorpay_payment_id : (cleanCouponCode ? `COUPON_${cleanCouponCode}` : (isItt ? transactionRef : null)),
        paymentMethod === 'RAZORPAY' ? razorpay_order_id : null,
        paymentMethod === 'IDT' ? deductionSource : (deductionSource || (cleanCouponCode ? `Coupon: ${cleanCouponCode}` : (paymentMethod === 'ROLE_WAIVER' ? 'Role Waiver' : null))),
        paymentMethod === 'IDT' ? passcode : null,
        screenshotUrl,
        transactionRef,
        transactionDate,
        Boolean(entry.is_waiting_list || entry.isWaitingList),
        entry.hotel_receipt_url || entry.hotelReceiptUrl || null,
        entry.hotel_name || entry.hotelName || null,
        paymentMethod === 'RAZORPAY' ? new Date() : null,
        paymentMethod === 'RAZORPAY' ? (entry._roleWarning || entry._centerWarning || entry._roundsWarning || entry._duplicateWarning ? 'Razorpay (Restriction Flagged)' : 'Razorpay') : null,
        submittedByUserId,
        submittedByEmail,
        Boolean(spotInvite),
        spotInvite?.invited_by || null,
        spotInvite?.id || null,
        Boolean(entry.is_waiting_list || entry.isWaitingList) ? 'pending_outside' : 'approved',
        entryTotalCost
      ];

      const res = await query(sql, values);
      const insertedReg = res.rows[0];
      insertedRecords.push(insertedReg);

      if (spotInvite?.id && insertedReg?.id) {
        try {
          await markSpotRegistrationUsed(query, spotInvite.id, insertedReg.id);
        } catch (spotUpdateErr) {
          console.warn('[Camp Register] Failed to mark spot registration used:', spotUpdateErr);
        }
      }
    }

    // 3.5 Auto-create student accounts for newly registered devotees & send Welcome Email
    for (const entry of entries) {
      const entryEmail = (entry.email || email || body.email || '').trim().toLowerCase();
      if (!entryEmail) continue;
      // If registration is placed on Waiting List, skip instant pass release until approved by administration
      if (Boolean(entry.is_waiting_list || entry.isWaitingList)) {
        console.log(`[Camp Register] Devotee ${entryEmail} is on Waiting List; holding pass release until admin approval.`);
        continue;
      }

      const entryParticipantName = entry.participant_name || entry.participantName || entry.poc_name || 'Participant';
      const matchingReg = insertedRecords.find(r =>
        (r.email || '').trim().toLowerCase() === entryEmail &&
        (r.participant_name || '').trim().toLowerCase() === entryParticipantName.trim().toLowerCase()
      ) || insertedRecords.find(r => (r.email || '').trim().toLowerCase() === entryEmail) || insertedRecords[0];
      const rawPhone = String(entry.whatsapp || entry.phone || entry.poc_contact || '');
      const entryWhatsapp = rawPhone.replace(/[^0-9]/g, '').slice(-10);
      const entryBirthDate = entry.birth_date || entry.birthDate || entry.dob || null;
      const rawCounselorSelection = entry.counselor_selection || entry.counselorSelection;
      const entryOtherCounselor = (entry.other_counselor || entry.otherCounselor || '').trim() || null;
      let entryCounselorName = entry.counselor_name || entry.counselorName || null;

      const isOtherCounselor = rawCounselorSelection === 'Other' || Boolean(entryOtherCounselor) || entryCounselorName === 'Other';
      const isNoneCounselor = rawCounselorSelection === 'None' || (entryCounselorName && entryCounselorName.trim().toLowerCase() === 'none');

      let userProfileCounselor: string | null = null;
      let userProfileOtherCounselor: string | null = null;
      let hierarchyBrahmachariCounselor: string | null = null;

      if (isOtherCounselor) {
        userProfileCounselor = 'Other';
        userProfileOtherCounselor = entryOtherCounselor || (entryCounselorName !== 'Other' ? entryCounselorName : null);
        hierarchyBrahmachariCounselor = userProfileOtherCounselor;
      } else if (isNoneCounselor) {
        userProfileCounselor = 'None';
        userProfileOtherCounselor = null;
        hierarchyBrahmachariCounselor = 'None';
      } else if (entryCounselorName) {
        userProfileCounselor = entryCounselorName;
        userProfileOtherCounselor = null;
        hierarchyBrahmachariCounselor = entryCounselorName;
      }

      const entryIntroducedToKc = entry.introduced_to_kc_in || entry.introducedToKcIn || entry.introducedToKcSince || null;
      const entryCampTrack = entry.camp_track || entry.campTrack || 'GS Camp - 1st Timer';

      // Ensure student's parent temple and center strictly equal the manager's assigned center & temple
      const studentTemple = (
        entry.assigned_temple ||
        entry.current_temple ||
        entry.currentTemple ||
        managerAssignedTemple ||
        managerCurrentTemple ||
        'ISKCON NVCC • PUNE'
      ).trim();

      const studentCenter = (
        entry.assigned_center ||
        entry.current_center ||
        entry.currentCenter ||
        entry.voice_name ||
        entry.voiceName ||
        managerAssignedCenter ||
        managerCurrentCenter ||
        'Central VOICE'
      ).trim();

      try {
        const userCheck = await query(
          `SELECT id, name, email FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
          [entryEmail]
        );

        if (userCheck.rows.length === 0) {
          // A. Devotee does NOT have an account: Create approved student account
          const newUserId = crypto.randomUUID();
          const first4Digits = entryWhatsapp.slice(0, 4) || '1234';
          const plainPassword = `${first4Digits}HareKrishna@108`;
          const salt = await bcrypt.genSalt(10);
          const passwordHash = await bcrypt.hash(plainPassword, salt);

          let counselorId = null;
          if (userProfileCounselor && userProfileCounselor !== 'Other' && userProfileCounselor !== 'None') {
            try {
              const cLookup = await query(
                `SELECT id FROM counselors WHERE LOWER(name) = LOWER($1) LIMIT 1`,
                [userProfileCounselor.trim()]
              );
              if (cLookup.rows.length > 0) {
                counselorId = cLookup.rows[0].id;
              }
            } catch (ce) {
              console.warn('Counselor lookup notice:', ce);
            }
          }

          const rawEntryRounds = entry.rounds !== undefined && entry.rounds !== null && entry.rounds !== ''
            ? parseInt(String(entry.rounds), 10)
            : null;
          const entryRounds = rawEntryRounds !== null && !isNaN(rawEntryRounds) ? rawEntryRounds : null;

          const hierarchyObj = {
            currentTemple: studentTemple,
            parentTemple: studentTemple, // MUST strictly equal current temple per user specification
            currentCenter: studentCenter,
            parentCenter: studentCenter, // MUST strictly equal current center
            center: studentCenter,
            counselor: userProfileCounselor || '',
            otherCounselor: userProfileOtherCounselor,
            brahmachariCounselor: hierarchyBrahmachariCounselor || '',
            counselorId: counselorId,
            ashram: 'Student and Not decided',
            introducedToKcIn: entryIntroducedToKc || '',
            birthDate: entryBirthDate || '',
            rounds: entryRounds
          };

          await query(
            `INSERT INTO users (
              id, email, name, phone, birth_date,
              role, verification_status, ashram,
              current_temple, parent_temple, current_center, parent_center, center,
              counselor, counselor_id, other_counselor, brahmachari_counselor, introduced_to_kc_in,
              rounds,
              password_hash, hierarchy,
              created_at, updated_at
            ) VALUES (
              $1, $2, $3, $4, $5,
              $6, $7, $8,
              $9, $10, $11, $12, $13,
              $14, $15, $16, $17, $18,
              $19,
              $20, $21,
              NOW(), NOW()
            )`,
            [
              newUserId,
              entryEmail,
              entryParticipantName,
              entryWhatsapp,
              entryBirthDate ? new Date(entryBirthDate) : null,
              [1], // Student role
              'approved', // Auto-approved because Center Manager registered them directly
              'Student and Not decided',
              studentTemple,
              studentTemple, // parent temple equals current temple
              studentCenter,
              studentCenter, // parent center equals current center
              studentCenter,
              userProfileCounselor || null,
              counselorId,
              userProfileOtherCounselor,
              hierarchyBrahmachariCounselor || null,
              entryIntroducedToKc || null,
              entryRounds,
              passwordHash,
              JSON.stringify(hierarchyObj)
            ]
          );

          // Asynchronously dispatch welcome email with login credentials & embedded digital pass
          // ONLY if payment is already confirmed (e.g. Razorpay or 100% Coupon).
          // For pending transfers (ITT/IDT), pass confirmation is held until administrative approval.
          if (!isPendingVerification) {
            sendCampDevoteeWelcomeAccountEmail({
              userEmail: entryEmail,
              userName: entryParticipantName,
              tempPassword: plainPassword,
              campTitle: camp.title,
              trackName: entryCampTrack,
              centerName: studentCenter,
              templeName: studentTemple,
              isExistingAccount: false,
              emailInstructions: camp.email_instructions || undefined,
              emailLinks: camp.email_links || undefined,
              registrationId: matchingReg?.id,
              userPhone: entryWhatsapp || matchingReg?.whatsapp || '',
              campStartDate: camp.start_date,
              campEndDate: camp.end_date,
              venue: camp.venue,
              mealInfo: {
                firstMealDate: matchingReg?.first_meal_date || entry.first_meal_date || entry.firstMealDate,
                firstMealType: matchingReg?.first_meal_type || entry.first_meal_type || entry.firstMealType,
                lastMealDate: matchingReg?.last_meal_date || entry.last_meal_date || entry.lastMealDate,
                lastMealType: matchingReg?.last_meal_type || entry.last_meal_type || entry.lastMealType,
                dinnerType: matchingReg?.dinner_type || entry.dinner_type || entry.dinnerType,
                accommodation: matchingReg?.accommodation || entry.accommodation,
              },
            }).catch((mailErr) => console.error('Failed to send welcome email to new student:', mailErr));
          } else {
            console.log(`[Camp Register] Transfer verification pending for ${entryEmail}; holding pass dispatch until admin approval.`);
          }
        } else {
          // B. Devotee ALREADY exists: Prevent duplicate account creation, send registration confirmation email with pass
          const rawEntryRounds = entry.rounds !== undefined && entry.rounds !== null && entry.rounds !== ''
            ? parseInt(String(entry.rounds), 10)
            : null;
          const entryRounds = rawEntryRounds !== null && !isNaN(rawEntryRounds) ? rawEntryRounds : null;

          if (entryRounds !== null) {
            try {
              await query(
                `UPDATE users 
                 SET rounds = $1,
                     hierarchy = jsonb_set(COALESCE(hierarchy, '{}'::jsonb), '{rounds}', to_jsonb($1::int))
                 WHERE id = $2`,
                [entryRounds, userCheck.rows[0].id]
              );
            } catch (updRoundsErr) {
              console.warn('Could not update rounds for existing user:', updRoundsErr);
            }
          }

          if (userProfileCounselor) {
            try {
              await query(
                `UPDATE users 
                 SET counselor = COALESCE(NULLIF(counselor, ''), $1),
                     other_counselor = CASE WHEN $1 = 'Other' THEN COALESCE(NULLIF(other_counselor, ''), $2) ELSE other_counselor END,
                     brahmachari_counselor = COALESCE(NULLIF(brahmachari_counselor, ''), $3)
                 WHERE id = $4 AND (counselor IS NULL OR counselor = '' OR counselor = 'None')`,
                [userProfileCounselor, userProfileOtherCounselor, hierarchyBrahmachariCounselor, userCheck.rows[0].id]
              );
            } catch (updErr) {
              console.warn('Could not update counselor for existing user:', updErr);
            }
          }
          if (!isPendingVerification) {
            sendCampDevoteeWelcomeAccountEmail({
              userEmail: entryEmail,
              userName: userCheck.rows[0].name || entryParticipantName,
              campTitle: camp.title,
              trackName: entryCampTrack,
              centerName: studentCenter,
              templeName: studentTemple,
              isExistingAccount: true,
              emailInstructions: camp.email_instructions || undefined,
              emailLinks: camp.email_links || undefined,
              registrationId: matchingReg?.id,
              userPhone: entryWhatsapp || matchingReg?.whatsapp || userCheck.rows[0].whatsapp || '',
              campStartDate: camp.start_date,
              campEndDate: camp.end_date,
              venue: camp.venue,
              mealInfo: {
                firstMealDate: matchingReg?.first_meal_date || entry.first_meal_date || entry.firstMealDate,
                firstMealType: matchingReg?.first_meal_type || entry.first_meal_type || entry.firstMealType,
                lastMealDate: matchingReg?.last_meal_date || entry.last_meal_date || entry.lastMealDate,
                lastMealType: matchingReg?.last_meal_type || entry.last_meal_type || entry.lastMealType,
                dinnerType: matchingReg?.dinner_type || entry.dinner_type || entry.dinnerType,
                accommodation: matchingReg?.accommodation || entry.accommodation,
              },
            }).catch((mailErr) => console.error('Failed to send camp registration email to existing student:', mailErr));
          } else {
            console.log(`[Camp Register] Transfer verification pending for existing devotee ${entryEmail}; holding pass dispatch until admin approval.`);
          }
        }
      } catch (accErr) {
        console.error('Non-blocking user account creation error:', accErr);
      }
    }

    // 3.6 If payment requires verification (ITT / IDT), notify the POC that their transfer is under review
    if (isPendingVerification) {
      const pocEmail = (body.email || email || entries[0]?.email || '').trim().toLowerCase();
      const pocName = body.pocName || body.poc_name || entries[0]?.poc_name || entries[0]?.pocName || 'Camp Coordinator';
      if (pocEmail) {
        sendCampTransferPendingPocEmail({
          pocEmail,
          pocName,
          campTitle: camp.title,
          participantCount: insertedRecords.length,
          paymentMethod,
          transactionRef: transactionRef || undefined,
          totalAmount: serverFinalTotal,
          centerName: managerAssignedCenter || managerCurrentCenter || undefined,
          templeName: managerAssignedTemple || managerCurrentTemple || undefined,
          emailInstructions: camp.email_instructions || undefined,
          emailLinks: camp.email_links || undefined,
        }).catch((err) => console.error('Failed to send pending transfer acknowledgment to POC:', err));
      }
    }

    // 4. Increment coupon used_count if a coupon was redeemed
    if (matchedCoupon && body.couponCode) {
      try {
        const cleanCode = String(body.couponCode).trim().toUpperCase();
        const updatedCoupons = (camp.special_waivers?.coupons || []).map((c: any) => {
          if (String(c.code).trim().toUpperCase() === cleanCode) {
            return {
              ...c,
              used_count: (Number(c.used_count) || 0) + 1
            };
          }
          return c;
        });
        const updatedSpecialWaivers = {
          ...camp.special_waivers,
          coupons: updatedCoupons
        };
        await query('UPDATE camps SET special_waivers = $1 WHERE id = $2', [
          JSON.stringify(updatedSpecialWaivers),
          campId
        ]);
      } catch (couponUpdateErr: any) {
        console.error('Non-blocking coupon usage increment error:', couponUpdateErr.message);
      }
    }

    // 5. Optional: Forward entries to Google Sheets webhook asynchronously if configured
    const sheetsWebhook = camp.payment_config?.sheets_webhook_url;
    if (sheetsWebhook) {
      try {
        const formattedData = insertedRecords.map((reg) => ({
          name: reg.participant_name,
          email: reg.email,
          phone: reg.whatsapp,
          event: reg.camp_track,
          gender: reg.gender,
          age: reg.age,
          counselorName: reg.counselor_name,
          firstMeal: `${reg.first_meal_date} - ${reg.first_meal_type}`,
          lastMeal: `${reg.last_meal_date} - ${reg.last_meal_type}`,
          accommodation: reg.accommodation,
          cost: reg.total_cost,
          paymentMethod: reg.payment_method,
          deductionSource: reg.deduction_source,
          passcode: reg.passcode,
          pocName: reg.poc_name,
          pocContact: reg.poc_contact,
          parentTemple: reg.parent_temple,
          voiceName: reg.voice_name,
          participantType: reg.participant_type,
          dinnerType: reg.dinner_type,
          marriedSinceYear: reg.married_since_year,
        }));

        const encodedData = encodeURIComponent(JSON.stringify(formattedData));
        const encodedRecipient = encodeURIComponent(email);
        fetch(`${sheetsWebhook}?data=${encodedData}&recipient=${encodedRecipient}`).catch((err) =>
          console.error('Non-blocking Google Sheets sync notice:', err.message)
        );
      } catch (sheetsErr) {
        console.error('Google Sheets forwarding error:', sheetsErr);
      }
    }

    if (paymentMethod === 'RAZORPAY' && razorpay_payment_id) {
      try {
        await query(
          `UPDATE camp_payment_orders 
           SET 
             status = 'registration_completed',
             payment_id = $1,
             updated_at = NOW()
           WHERE order_id = $2 OR payment_id = $1`,
          [razorpay_payment_id, razorpay_order_id]
        );
      } catch (orderUpdateErr) {
        console.error('Failed to update camp_payment_orders on registration success:', orderUpdateErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: isPendingVerification
        ? `Registration recorded! Your ${paymentMethod === 'INTER_TEMPLE_TRANSFER' || paymentMethod === 'ITT' ? 'ISKCON to ISKCON Transfer' : paymentMethod} transfer details have been submitted and are pending verification.`
        : 'Camp registrations submitted successfully!',
      groupId,
      count: insertedRecords.length,
      paymentStatus,
      registrations: insertedRecords,
    });
  } catch (error: any) {
    console.error('Camp registration endpoint error:', error);
    try {
      const b = body || {};
      if (b.paymentMethod === 'RAZORPAY' && (b.razorpay_payment_id || b.razorpay_order_id)) {
        await query(
          `UPDATE camp_payment_orders 
           SET 
             status = 'registration_failed',
             payment_id = COALESCE($1, payment_id),
             error_message = $2,
             updated_at = NOW()
           WHERE order_id = $3 OR payment_id = $1`,
          [b.razorpay_payment_id || null, error.message || 'Registration failed', b.razorpay_order_id || null]
        );
      }
    } catch (orderFailErr) {
      console.error('Failed to log registration failure into camp_payment_orders:', orderFailErr);
    }
    return NextResponse.json({ error: error.message || 'Internal server error processing registration' }, { status: 500 });
  }
}
