import nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';
import pool from '../db';
import dns from 'dns/promises';
import { formatParticipantMealDate, formatParticipantDateRange } from '../camp-cost';

// Force Node to prefer IPv4 DNS resolution (avoids broken IPv6 routing on hosting droplets)
import { setDefaultResultOrder } from 'dns';
setDefaultResultOrder('ipv4first');

// Initialize the Nodemailer transporter using environment variables
const smtpPass = (process.env.SMTP_PASS || '').replace(/^"|"$/g, '');
const smtpUser = (process.env.SMTP_USER || '').replace(/^"|"$/g, '');
const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^"|"$/g, '');

// We create a cached transporter.
let _transporterCache: Transporter | null = null;

async function getTransporter(): Promise<Transporter> {
    if (_transporterCache) return _transporterCache;

    const isGmail = smtpHost.includes('gmail') || smtpUser.includes('gmail') || smtpUser.includes('voicepune') || smtpUser.includes('iskcon');

    if (isGmail) {
        _transporterCache = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: smtpUser,
                pass: smtpPass,
            },
        });
    } else {
        _transporterCache = nodemailer.createTransport({
            host: smtpHost,
            port: parseInt(process.env.SMTP_PORT || '587'),
            secure: process.env.SMTP_SECURE === 'true',
            auth: {
                user: smtpUser,
                pass: smtpPass,
            },
            connectionTimeout: 15000,
            greetingTimeout: 15000,
            socketTimeout: 15000,
        });
    }

    return _transporterCache;
}

const SENDER_EMAIL = (process.env.SMTP_FROM_EMAIL || '"VOICE Gurukul" <manager@voicepune.com>').replace(/^"|"$/g, '');

export interface EmailDispatchOptions {
    to: string | string[];
    subject: string;
    html: string;
    text?: string;
    from?: string;
    replyTo?: string;
}

/**
 * Universal email dispatcher: Sends via direct droplet SMTP using ISKCON credentials.
 */
export async function dispatchEmail(options: EmailDispatchOptions): Promise<boolean> {
    const serviceUrl = process.env.VERCEL_EMAIL_SERVICE_URL;
    
    // 1. Prioritize Vercel microservice to avoid 15+ second SMTP timeouts on Droplets
    if (serviceUrl) {
        try {
            const apiKey = process.env.EMAIL_API_KEY || '';
            if (!apiKey) {
                console.warn("[Email Dispatcher] WARNING: process.env.EMAIL_API_KEY is not defined!");
            }
            console.log(`[Email Dispatcher] Sending via Vercel service...`);
            const res = await fetch(serviceUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
                body: JSON.stringify({
                    to: options.to,
                    subject: options.subject,
                    html: options.html,
                    text: options.text,
                    from: options.from || SENDER_EMAIL,
                    replyTo: options.replyTo,
                }),
            });
            if (res.ok) {
                const data = await res.json();
                console.log(`[Email Dispatcher] Delivered successfully via Vercel:`, data.messageId || data);
                return true;
            }
            console.warn(`[Email Dispatcher] Vercel service returned error status ${res.status}, trying SMTP fallback...`);
        } catch (vErr) {
            console.error('[Email Dispatcher] Vercel service failed, trying SMTP fallback:', vErr);
        }
    }

    // 2. Direct SMTP (works locally, or if DigitalOcean port blocks are removed)
    try {
        console.log(`[Email Dispatcher] Attempting delivery via direct SMTP...`);
        const t = await getTransporter();
        const info = await t.sendMail({
            from: options.from || SENDER_EMAIL,
            to: Array.isArray(options.to) ? options.to.join(', ') : options.to,
            replyTo: options.replyTo,
            subject: options.subject,
            html: options.html,
            text: options.text,
        });
        console.log(`[Email Dispatcher] Successfully delivered via SMTP to ${Array.isArray(options.to) ? options.to.join(', ') : options.to}:`, info.messageId);
        return true;
    } catch (smtpErr) {
        console.error('[Email Dispatcher] SMTP delivery failed:', smtpErr);
        return false;
    }
}

// A shared premium email header and footer styling helper to ensure visual consistency
function getEmailWrapper(title: string, bodyContent: string, isAlert = false) {
    const primaryColor = isAlert ? '#dc2626' : '#ea580c';
    const secondaryColor = isAlert ? '#ef4444' : '#f97316';
    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://voicegurukul.com').replace(/\/$/, '');
    
    return `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; padding: 40px 20px; color: #1e293b; line-height: 1.6;">
            <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0;">
                
                <!-- Premium Gradient Header with Official Logo -->
                <div style="background: linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%); padding: 28px 25px; text-align: center;">
                    <div style="margin-bottom: 10px;">
                        <img 
                            src="${appUrl}/images/voice-logo.png" 
                            alt="VOICE Gurukul" 
                            width="160"
                            height="30"
                            style="height: 32px; width: auto; max-width: 170px; display: inline-block; background-color: #ffffff; padding: 4px 10px; border-radius: 6px; box-shadow: 0 2px 4px rgba(0,0,0,0.12); vertical-align: middle;" 
                        />
                    </div>
                    <div style="font-size: 12px; font-weight: 700; color: rgba(255,255,255,0.9); text-transform: uppercase; letter-spacing: 0.15em; margin-bottom: 6px;">VOICE Gurukul</div>
                    <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.025em; text-shadow: 0 2px 4px rgba(0,0,0,0.1);">${title}</h1>
                </div>
                
                <!-- Email Content Area -->
                <div style="padding: 40px 35px;">
                    ${bodyContent}
                </div>
                
                <!-- Premium Footer -->
                <div style="background-color: #f1f5f9; padding: 30px; text-align: center; border-top: 1px solid #e2e8f0;">
                    <div style="font-size: 14px; font-weight: 600; color: #ea580c; margin-bottom: 12px; font-style: italic;">
                        Hare Krishna Hare Krishna Krishna Krishna Hare Hare<br/>
                        Hare Rama Hare Rama Rama Rama Hare Hare
                    </div>
                    <div style="font-size: 12px; color: #64748b; margin-top: 15px;">
                        &copy; 2026 VOICE Gurukul. All rights reserved.<br/>
                        Spiritual Platform for Sadhana, Education, and Community Connection.
                    </div>
                </div>
                
            </div>
        </div>
    `;
}

async function getEmailTemplate(key: string, aliasKey?: string) {
    try {
        let result = await pool.query('SELECT * FROM email_templates WHERE key = $1 LIMIT 1', [key]);
        if (result.rows && result.rows.length > 0) {
            return result.rows[0];
        }
        if (aliasKey) {
            result = await pool.query('SELECT * FROM email_templates WHERE key = $1 LIMIT 1', [aliasKey]);
            if (result.rows && result.rows.length > 0) {
                return result.rows[0];
            }
        }
    } catch (e) {
        console.error('Failed to query email template from DB:', e);
    }
    return null;
}

/**
 * Sends a notification email to the managers for a new user registration.
 */
export async function sendRegistrationNotification(
    managerEmail: string,
    managerName: string,
    newUser: any,
    approveLink: string
) {
    if (!process.env.SMTP_USER) {
        console.warn(`[Mock Email] Would send Registration Mail to ${managerEmail} for user ${newUser.name}`);
        console.warn(`Approve Link: ${approveLink}`);
        return true;
    }

    const template = await getEmailTemplate('user_registered_admin_notification', 'registration_notification');
    if (template && !template.is_enabled) {
        console.log(`[Email Skipped] Template 'registration_notification' is disabled.`);
        return true;
    }

    const detailRow = (label: string, value: string) => `
        <tr>
            <td style="padding: 12px 0; border-bottom: 1px solid #f1f5f9; color: #64748b; font-size: 14px; font-weight: 500; width: 35%;">${label}</td>
            <td style="padding: 12px 0; border-bottom: 1px solid #f1f5f9; color: #0f172a; font-size: 14px; font-weight: 600;">${value}</td>
        </tr>
    `;

    let subject = 'New User Registration Pending Approval';
    let htmlContent = '';

    if (template) {
        const uPhone = newUser.phone || 'N/A';
        const cName = newUser.hierarchy?.counselor === 'Other' ? (newUser.hierarchy?.otherCounselor || 'Other') : (newUser.hierarchy?.counselor || 'N/A');
        const aName = newUser.hierarchy?.ashram || 'N/A';
        const tName = newUser.hierarchy?.currentTemple === 'Other' ? (newUser.hierarchy?.otherTemple || 'Other') : (newUser.hierarchy?.currentTemple || 'N/A');
        const ctName = newUser.hierarchy?.currentCenter === 'Other' ? (newUser.hierarchy?.otherCenter || 'Other') : (newUser.hierarchy?.currentCenter || 'N/A');

        subject = template.subject
            .replace(/{managerName}/g, managerName)
            .replace(/{userName}/g, newUser.name);
        const templateBody = template.body_html || template.body || '';
        const body = templateBody
            .replace(/{managerName}/g, managerName)
            .replace(/{userName}/g, newUser.name)
            .replace(/{userEmail}/g, newUser.email)
            .replace(/{userPhone}/g, uPhone)
            .replace(/{counselorName}/g, cName)
            .replace(/{ashramName}/g, aName)
            .replace(/{templeName}/g, tName)
            .replace(/{centerName}/g, ctName)
            .replace(/{approveLink}/g, approveLink);
        htmlContent = getEmailWrapper(template.name || 'Registration Pending', body);
    } else {
        const htmlBody = `
            <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${managerName}</strong>,</p>
            <p style="font-size: 16px; color: #334155; margin-bottom: 25px;">A new devotee has registered on the sadhana platform and is pending your approval.</p>
            
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 25px; margin: 30px 0;">
                <h4 style="margin: 0 0 15px 0; color: #475569; font-size: 14px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px;">Registration Details:</h4>
                <table style="width: 100%; border-collapse: collapse;">
                    ${detailRow('Full Name', newUser.name)}
                    ${detailRow('Email Address', newUser.email)}
                    ${newUser.phone ? detailRow('Phone Number', newUser.phone) : ''}
                    ${newUser.whatsapp ? detailRow('WhatsApp Number', newUser.whatsapp) : ''}
                    ${newUser.current_temple ? detailRow('Temple', newUser.current_temple) : ''}
                </table>
            </div>

            <p style="font-size: 15px; color: #334155; margin-bottom: 30px;">Please click the button below to review, assign roles, and verify the registration details:</p>
            
            <div style="text-align: center; margin: 35px 0;">
                <a href="${approveLink}" style="background: linear-gradient(135deg, #ea580c 0%, #d97706 100%); color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 700; display: inline-block; font-size: 16px; box-shadow: 0 4px 6px -1px rgba(234, 88, 12, 0.2), 0 2px 4px -1px rgba(234, 88, 12, 0.1);">Approve Registration</a>
            </div>
        `;
        htmlContent = getEmailWrapper('New Registration', htmlBody);
    }

    return await dispatchEmail({
        to: managerEmail,
        subject: subject,
        html: htmlContent,
    });
}

/**
 * Sends a registration receipt / acknowledgement email to the newly registered devotee.
 */
export async function sendDevoteeRegistrationConfirmation(userEmail: string, userName: string) {
    const template = await getEmailTemplate('user_registration_confirmation', 'registration_confirmation');
    let subject = `Welcome to VOICE Gurukul - Registration Received (${userName})`;
    let htmlContent = '';

    if (template && template.is_enabled) {
        subject = template.subject.replace(/{userName}/g, userName);
        const templateBody = template.body_html || template.body || '';
        const body = templateBody
            .replace(/{userName}/g, userName)
            .replace(/{userEmail}/g, userEmail);
        htmlContent = getEmailWrapper(template.name || 'Registration Received', body);
    } else {
        const htmlBody = `
            <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${userName}</strong>,</p>
            <p style="font-size: 16px; color: #334155; line-height: 1.6;">Thank you for registering on <strong>VOICE Gurukul</strong>! Your application details have been successfully submitted and are currently under review by the authority.</p>
            
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin: 25px 0;">
                <p style="margin: 0; color: #475569; font-size: 14px;"><strong>Status:</strong> <span style="color: #ea580c; font-weight: 700;">Pending Verification</span></p>
                <p style="margin: 8px 0 0 0; color: #64748b; font-size: 13px;">You will receive an approval email as soon as your account is activated.</p>
            </div>

            <p style="font-size: 14px; color: #64748b;">If you have any questions, feel free to contact your center coordinator.</p>
        `;
        htmlContent = getEmailWrapper('Registration Received', htmlBody);
    }

    return await dispatchEmail({
        to: userEmail,
        subject: subject,
        html: htmlContent,
    });
}

/**
 * Sends a welcome/approval notification to the newly approved user.
 */
export async function sendApprovalNotification(userEmail: string, userName: string, dashboardUrl: string) {
    if (!process.env.SMTP_USER) {
        console.warn(`[Mock Email] Would send Approval Welcome Mail to ${userEmail} for user ${userName}`);
        return true;
    }

    const template = await getEmailTemplate('user_approved_notification', 'welcome_approved');
    if (template && !template.is_enabled) {
        console.log(`[Email Skipped] Template 'welcome_approved' is disabled.`);
        return true;
    }

    let subject = 'Your VOICE Gurukul Account is Approved!';
    let htmlContent = '';

    if (template) {
        subject = template.subject.replace(/{userName}/g, userName);
        const templateBody = template.body_html || template.body || '';
        let body = templateBody
            .replace(/{userName}/g, userName)
            .replace(/{dashboardUrl}/g, dashboardUrl);
        body += `
            <div style="text-align: center; margin: 35px 0;">
                <a href="${dashboardUrl}" style="background: linear-gradient(135deg, #ea580c 0%, #d97706 100%); color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 700; display: inline-block; font-size: 16px; box-shadow: 0 4px 6px -1px rgba(234, 88, 12, 0.2);">Go to Dashboard</a>
            </div>
        `;
        htmlContent = getEmailWrapper(template.name || 'Account Approved!', body);
    } else {
        const htmlBody = `
            <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${userName}</strong>,</p>
            <p style="font-size: 16px; color: #334155; margin-bottom: 25px;">Your registration with VOICE Gurukul has been approved.</p>
            
            <div style="text-align: center; margin: 35px 0;">
                <a href="${dashboardUrl}" style="background: linear-gradient(135deg, #ea580c 0%, #d97706 100%); color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 700; display: inline-block; font-size: 16px; box-shadow: 0 4px 6px -1px rgba(234, 88, 12, 0.2), 0 2px 4px -1px rgba(234, 88, 12, 0.1);">Go to Dashboard</a>
            </div>
            
            <p style="font-size: 15px; color: #334155;">Thank you for registering. We look forward to supporting your spiritual journey.</p>
        `;
        htmlContent = getEmailWrapper('Account Approved!', htmlBody);
    }

    return await dispatchEmail({
        to: userEmail,
        subject: subject,
        html: htmlContent,
    });
}

/**
 * Sends a rejection notification to the user.
 */
export async function sendRejectionNotification(userEmail: string, userName: string, rejectionReason: string) {
    if (!process.env.SMTP_USER) {
        console.warn(`[Mock Email] Would send Rejection Mail to ${userEmail} for user ${userName}`);
        console.warn(`Reason: ${rejectionReason}`);
        return true;
    }

    const template = await getEmailTemplate('user_rejected_notification', 'welcome_rejected');
    if (template && !template.is_enabled) {
        console.log(`[Email Skipped] Template 'user_rejected_notification' is disabled.`);
        return true;
    }

    let subject = 'Update Regarding Your VOICE Gurukul Registration';
    let htmlContent = '';

    if (template) {
        subject = template.subject.replace(/{userName}/g, userName);
        const templateBody = template.body_html || template.body || '';
        const body = templateBody
            .replace(/{userName}/g, userName)
            .replace(/{userEmail}/g, userEmail)
            .replace(/{rejectionReason}/g, rejectionReason)
            .replace(/{loginLink}/g, `${process.env.NEXT_PUBLIC_APP_URL || 'https://voicegurukul.com'}/auth/login`);
        htmlContent = getEmailWrapper(template.name || 'Application Update', body, true);
    } else {
        const htmlBody = `
            <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${userName}</strong>,</p>
            <p style="font-size: 16px; color: #334155;">Thank you for your application to VOICE Gurukul. After reviewing your registration details, we are unable to approve your application at this time.</p>
            
            <div style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 12px; padding: 20px; margin: 30px 0;">
                <h4 style="margin: 0 0 8px 0; color: #991b1b; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;">Reason for Rejection:</h4>
                <p style="margin: 0; color: #7f1d1d; font-size: 15px; font-style: italic; line-height: 1.5;">&ldquo;${rejectionReason}&rdquo;</p>
            </div>

            <p style="font-size: 16px; color: #334155; margin-bottom: 30px;">Do not worry! You can log back into your account, update any incorrect details, and resubmit your application for review.</p>
            
            <div style="text-align: center; margin: 30px 0;">
                <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://voicegurukul.com'}/auth/login" style="background-color: #475569; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; display: inline-block; font-size: 15px;">Login and Re-submit</a>
            </div>
        `;
        htmlContent = getEmailWrapper('Application Update', htmlBody, true);
    }

    return await dispatchEmail({
        to: userEmail,
        subject: subject,
        html: htmlContent,
    });
}

/**
 * Sends a password reset email to a user.
 */
export async function sendForgotPasswordEmail(userEmail: string, userName: string, resetLink: string) {
    if (!process.env.SMTP_USER) {
        console.warn(`[Mock Email] Would send Forgot Password Mail to ${userEmail} for user ${userName}`);
        console.warn(`Reset Link: ${resetLink}`);
        return true;
    }

    const template = await getEmailTemplate('password_reset_otp', 'forgot_password');
    if (template && !template.is_enabled) {
        console.log(`[Email Skipped] Template 'password_reset_otp' is disabled.`);
        return true;
    }

    let subject = 'Reset Your VOICE Gurukul Password';
    let htmlContent = '';

    if (template) {
        subject = template.subject.replace(/{userName}/g, userName);
        const templateBody = template.body_html || template.body || '';
        const body = templateBody
            .replace(/{userName}/g, userName)
            .replace(/{userEmail}/g, userEmail)
            .replace(/{resetLink}/g, resetLink);
        htmlContent = getEmailWrapper(template.name || 'Reset Password Request', body);
    } else {
        const htmlBody = `
            <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${userName}</strong>,</p>
            <p style="font-size: 16px; color: #334155; margin-bottom: 25px;">You requested to reset your password for your VOICE Gurukul account. Click the button below to set a new password:</p>
            
            <div style="text-align: center; margin: 35px 0;">
                <a href="${resetLink}" style="background: linear-gradient(135deg, #ea580c 0%, #d97706 100%); color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 700; display: inline-block; font-size: 16px; box-shadow: 0 4px 6px -1px rgba(234, 88, 12, 0.2), 0 2px 4px -1px rgba(234, 88, 12, 0.1);">Reset Password</a>
            </div>
            
            <p style="font-size: 14px; color: #64748b;">This reset link is valid for 1 hour. If you did not request this, you can safely ignore this email; your password will remain unchanged.</p>
        `;
        htmlContent = getEmailWrapper('Reset Password Request', htmlBody);
    }

    return await dispatchEmail({
        to: userEmail,
        subject: subject,
        html: htmlContent,
    });
}

/**
 * Sends a notification to the user when their spiritual profile details update has been approved.
 */
export async function sendProfileUpdateApprovalNotification(userEmail: string, userName: string, dashboardUrl: string, changedFields: string[]) {
    if (!process.env.SMTP_USER) {
        console.warn(`[Mock Email] Would send Profile Update Approval Mail to ${userEmail} for user ${userName}`);
        return true;
    }

    const template = await getEmailTemplate('profile_update_approved', 'profile_update_approval');
    if (template && !template.is_enabled) {
        console.log(`[Email Skipped] Template 'profile_update_approval' is disabled.`);
        return true;
    }

    // Format list of changes nicely
    const formatFieldLabel = (f: string) => f.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase());
    const changesList = changedFields.map(f => `<li style="margin-bottom: 6px; font-weight: 600;">${formatFieldLabel(f)}</li>`).join('');

    let subject = 'Spiritual Profile Update Approved - VOICE Gurukul';
    let htmlContent = '';

    if (template) {
        subject = template.subject.replace(/{userName}/g, userName);
        let body = template.body
            .replace(/{userName}/g, userName)
            .replace(/{dashboardUrl}/g, dashboardUrl)
            .replace(/{fieldsList}/g, changesList);
        htmlContent = getEmailWrapper(template.name || 'Profile Update Approved', body);
    } else {
        const htmlBody = `
            <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${userName}</strong>,</p>
            <p style="font-size: 16px; color: #334155; line-height: 1.6;">Your requested spiritual profile update has been reviewed and <strong>approved</strong> by the authority.</p>
            
            ${changedFields.length > 0 ? `
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin: 25px 0;">
                <h4 style="color: #475569; margin-top: 0; margin-bottom: 12px; font-size: 14px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e2e8f0; padding-bottom: 6px;">Approved Changes:</h4>
                <ul style="margin: 0; padding-left: 20px; color: #0f172a; font-size: 14px;">
                    ${changesList}
                </ul>
            </div>
            ` : ''}

            <p style="font-size: 15px; color: #334155; margin-bottom: 30px;">The updated details are now live on your profile.</p>

            <div style="text-align: center; margin: 30px 0;">
                <a href="${dashboardUrl}" style="background: linear-gradient(135deg, #ea580c 0%, #d97706 100%); color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: 700; display: inline-block; font-size: 15px; box-shadow: 0 4px 6px -1px rgba(234, 88, 12, 0.2);">View Profile</a>
            </div>
        `;
        htmlContent = getEmailWrapper('Profile Update Approved', htmlBody);
    }

    return await dispatchEmail({
        to: userEmail,
        subject: subject,
        html: htmlContent,
    });
}

/**
 * Sends a welcome email to a new or existing devotee registered for a camp by their Center Manager.
 * For new accounts, it includes their login credentials (temporary password) and login link.
 */
export async function sendCampDevoteeWelcomeAccountEmail(params: {
    userEmail: string;
    userName: string;
    tempPassword?: string;
    campTitle: string;
    trackName: string;
    centerName?: string;
    templeName?: string;
    isExistingAccount?: boolean;
    emailInstructions?: string;
    emailLinks?: Array<{ id?: string; title: string; url: string; type?: string }>;
    registrationId?: string;
    userPhone?: string;
    campStartDate?: string;
    campEndDate?: string;
    venue?: string;
    mealInfo?: {
        firstMealDate?: string;
        firstMealType?: string;
        lastMealDate?: string;
        lastMealType?: string;
        dinnerType?: string;
        accommodation?: string | boolean;
    };
}) {
    const {
        userEmail,
        userName,
        tempPassword,
        campTitle,
        trackName,
        centerName = 'Central VOICE',
        templeName = 'ISKCON NVCC • PUNE',
        isExistingAccount = false,
        emailInstructions,
        emailLinks = [],
        registrationId,
        userPhone,
        campStartDate,
        campEndDate,
        mealInfo,
    } = params;

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://voicegurukul.com').replace(/\/$/, '');
    const loginUrl = `${appUrl}/auth/login`;
    const campPassUrl = `${appUrl}/dashboard/camp`;

    const subject = isExistingAccount
        ? `Camp Registration Confirmed: ${campTitle} (${trackName})`
        : `Welcome to VOICE Gurukul - Your Account Details & ${campTitle} Registration`;

    const detailRow = (label: string, value: string, isHighlight = false) => `
        <tr>
            <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; color: #64748b; font-size: 14px; width: 38%;">${label}</td>
            <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; color: ${isHighlight ? '#ea580c' : '#0f172a'}; font-size: 14px; font-weight: 700; ${isHighlight ? 'font-family: monospace; font-size: 15px;' : ''}">${value}</td>
        </tr>
    `;

    // Format custom action links (WhatsApp, Docs, YouTube, Maps, Website)
    const validLinks = Array.isArray(emailLinks) ? emailLinks.filter(l => l && l.url && l.title) : [];
    let customLinksHtml = '';

    if (validLinks.length > 0) {
        const renderedButtons = validLinks.map((link) => {
            const url = (link.url || '').trim();
            const title = (link.title || '').trim();
            const lowerUrl = url.toLowerCase();
            const linkType = (link.type || '').toLowerCase();

            let btnBg = '#ea580c';
            let btnGradient = 'linear-gradient(135deg, #ea580c 0%, #d97706 100%)';
            let icon = '🔗';

            if (linkType === 'whatsapp' || lowerUrl.includes('chat.whatsapp.com') || lowerUrl.includes('wa.me')) {
                btnBg = '#25D366';
                btnGradient = 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)';
                icon = '💬';
            } else if (linkType === 'video' || lowerUrl.includes('youtube.com') || lowerUrl.includes('youtu.be')) {
                btnBg = '#dc2626';
                btnGradient = 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)';
                icon = '▶️';
            } else if (linkType === 'document' || lowerUrl.includes('docs.google.com') || lowerUrl.includes('.pdf')) {
                btnBg = '#2563eb';
                btnGradient = 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)';
                icon = '📄';
            } else if (linkType === 'map' || lowerUrl.includes('maps.google') || lowerUrl.includes('goo.gl')) {
                btnBg = '#059669';
                btnGradient = 'linear-gradient(135deg, #10b981 0%, #047857 100%)';
                icon = '📍';
            }

            return `
                <div style="margin-bottom: 16px; padding: 14px 16px; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px;">
                    <div style="margin-bottom: 8px;">
                        <a href="${url}" target="_blank" rel="noopener noreferrer" style="background: ${btnGradient}; background-color: ${btnBg}; color: #ffffff; padding: 10px 22px; text-decoration: none; border-radius: 8px; font-weight: 700; display: inline-block; font-size: 14px; box-shadow: 0 3px 6px -1px rgba(0,0,0,0.12);">
                            ${icon} ${title}
                        </a>
                    </div>
                    <div style="font-size: 11.5px; color: #64748b; line-height: 1.4; word-break: break-all;">
                        Direct link: <a href="${url}" target="_blank" rel="noopener noreferrer" style="color: #2563eb; text-decoration: underline;">${url}</a>
                    </div>
                </div>
            `;
        }).join('');

        customLinksHtml = `
            <div style="background-color: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 20px; margin: 25px 0;">
                <h4 style="margin: 0 0 14px 0; color: #334155; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px;">
                    📢 Important Camp Links &amp; Groups
                </h4>
                ${renderedButtons}
            </div>
        `;
    }

    // Format custom instructions / notice if provided by admin
    let customNoticeHtml = '';
    if (emailInstructions && emailInstructions.trim()) {
        const safeInstructions = emailInstructions.trim().replace(/\n/g, '<br/>');
        customNoticeHtml = `
            <div style="background-color: #fffbeb; border: 1.5px solid #fde68a; border-radius: 12px; padding: 18px 20px; margin: 25px 0;">
                <h4 style="margin: 0 0 10px 0; color: #92400e; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; display: flex; align-items: center;">
                    📌 Special Announcement &amp; Instructions
                </h4>
                <div style="font-size: 13.5px; color: #78350f; line-height: 1.6;">
                    ${safeInstructions}
                </div>
            </div>
        `;
    }

    // Pass details & QR Code generation: use participant's registered dates (not entire camp duration)
    const formattedDates = formatParticipantDateRange(
        mealInfo?.firstMealDate,
        mealInfo?.lastMealDate,
        campStartDate,
        campEndDate,
        undefined,
        true
    );

    const verifyUrl = registrationId
        ? `${appUrl}/camps/verify-pass?id=${encodeURIComponent(registrationId)}`
        : campPassUrl;

    const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(verifyUrl)}&format=png`;

    const passBadge = registrationId
        ? `PASS #${registrationId.slice(0, 8).toUpperCase()}`
        : 'CONFIRMED PASS';

    let mealSummaryHtml = '';
    if (mealInfo && (mealInfo.firstMealDate || mealInfo.lastMealDate || mealInfo.accommodation)) {
        const formattedFirstMeal = formatParticipantMealDate(mealInfo.firstMealDate, campStartDate);
        const formattedLastMeal = formatParticipantMealDate(mealInfo.lastMealDate, campStartDate);

        mealSummaryHtml = `
            <div style="margin-top: 14px; background-color: #fff7ed; border: 1px solid #fed7aa; border-radius: 8px; padding: 10px 14px;">
                <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                    <tr>
                        <td style="color: #9a3412; font-weight: 700; width: 33%; vertical-align: top;">
                            🍽️ First Meal:<br/>
                            <span style="color: #431407; font-weight: 800;">${formattedFirstMeal || mealInfo.firstMealDate || 'Included'} ${mealInfo.firstMealType ? `(${mealInfo.firstMealType})` : ''}</span>
                        </td>
                        <td style="color: #9a3412; font-weight: 700; width: 33%; vertical-align: top;">
                            🍽️ Last Meal:<br/>
                            <span style="color: #431407; font-weight: 800;">${formattedLastMeal || mealInfo.lastMealDate || 'Included'} ${mealInfo.lastMealType ? `(${mealInfo.lastMealType})` : ''}</span>
                        </td>
                        <td style="color: #9a3412; font-weight: 700; width: 33%; vertical-align: top;">
                            🏠 Accommodation:<br/>
                            <span style="color: #431407; font-weight: 800;">${mealInfo.accommodation ? 'Opted' : 'Not Opted'}</span>
                        </td>
                    </tr>
                </table>
            </div>
        `;
    }

    const embeddedPassHtml = `
        <!-- OFFICIAL EMBEDDED DIGITAL CAMP PASS (SHOW DIRECTLY ON PHONE) -->
        <div style="margin: 28px 0; border: 2.5px dashed #ea580c; background: linear-gradient(180deg, #fffaf5 0%, #ffffff 100%); border-radius: 16px; overflow: hidden; box-shadow: 0 4px 14px rgba(234, 88, 12, 0.09);">
            <!-- Pass Top Banner -->
            <div style="background: linear-gradient(135deg, #ea580c 0%, #c2410c 100%); padding: 12px 18px; color: #ffffff;">
                <table style="width: 100%; border-collapse: collapse;">
                    <tr>
                        <td style="vertical-align: middle; text-align: left;">
                            <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; background-color: rgba(255,255,255,0.22); padding: 3px 8px; border-radius: 4px; display: inline-block;">
                                🎟️ Official Camp Digital Pass
                            </span>
                        </td>
                        <td style="vertical-align: middle; text-align: right;">
                            <span style="font-size: 11px; font-weight: 700; color: #ffedd5; font-family: monospace;">
                                ${passBadge}
                            </span>
                        </td>
                    </tr>
                </table>
            </div>

            <!-- VOICE Institutional Branding Header with Official Logo -->
            <div style="text-align: center; padding: 12px 16px 10px 16px; border-bottom: 1px solid #fed7aa; background-color: #ffffff;">
                <img 
                    src="${appUrl}/images/voice-logo.png" 
                    alt="VOICE - Rekindling Wisdom, Reviving Love" 
                    width="190"
                    height="32"
                    style="height: 32px; width: auto; max-width: 190px; display: inline-block; vertical-align: middle;" 
                />
            </div>

            <!-- Pass Content -->
            <div style="padding: 20px;">
                <table style="width: 100%; border-collapse: collapse;">
                    <tr>
                        <!-- Left Details Column -->
                        <td style="vertical-align: top; padding-right: 15px;">
                            <div style="font-size: 11px; font-weight: 800; color: #ea580c; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 3px;">
                                ${campTitle}
                            </div>
                            <div style="font-size: 18px; font-weight: 900; color: #0f172a; margin-bottom: 8px; letter-spacing: -0.02em;">
                                ${userName}
                            </div>
                            
                            <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
                                <tr>
                                    <td style="padding: 3px 0; color: #64748b; font-weight: 700; width: 68px;">CAMP:</td>
                                    <td style="padding: 3px 0; color: #9a3412; font-weight: 800;">${trackName}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 3px 0; color: #64748b; font-weight: 700;">CENTER:</td>
                                    <td style="padding: 3px 0; color: #0f172a; font-weight: 700;">${centerName}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 3px 0; color: #64748b; font-weight: 700;">TEMPLE:</td>
                                    <td style="padding: 3px 0; color: #0f172a; font-weight: 700;">${templeName}</td>
                                </tr>
                                ${formattedDates ? `
                                <tr>
                                    <td style="padding: 3px 0; color: #64748b; font-weight: 700;">DATES:</td>
                                    <td style="padding: 3px 0; color: #0f172a; font-weight: 700;">${formattedDates}</td>
                                </tr>
                                ` : ''}
                                ${userPhone ? `
                                <tr>
                                    <td style="padding: 3px 0; color: #64748b; font-weight: 700;">CONTACT:</td>
                                    <td style="padding: 3px 0; color: #0f172a; font-weight: 700; font-family: monospace;">${userPhone}</td>
                                </tr>
                                ` : ''}
                            </table>
                        </td>

                        <!-- Right QR Code Column -->
                        <td style="vertical-align: top; text-align: center; width: 140px;">
                            <div style="display: inline-block; background-color: #ffffff; padding: 8px; border: 1.5px solid #cbd5e1; border-radius: 10px; box-shadow: 0 2px 6px rgba(0,0,0,0.06); text-align: center;">
                                <a href="${verifyUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration: none; display: block;">
                                    <img 
                                        src="${qrImgUrl}" 
                                        alt="Official Camp Pass QR Code" 
                                        width="120" 
                                        height="120" 
                                        style="display: block; width: 120px; height: 120px; border: 0; outline: none; margin: 0 auto;" 
                                    />
                                </a>
                                <div style="font-size: 9px; font-weight: 900; color: #0f172a; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 6px;">
                                    SCAN PASS
                                </div>
                                <div style="font-size: 8px; color: #64748b; margin-top: 2px;">
                                    Wristband &amp; Meals
                                </div>
                            </div>
                        </td>
                    </tr>
                </table>

                ${mealSummaryHtml}

                <!-- Direct In-Mail Pass Note -->
                <div style="margin-top: 14px; padding-top: 10px; border-top: 1px dashed #fdba74; text-align: center;">
                    <span style="font-size: 11px; color: #9a3412; font-weight: 700;">
                        📱 <strong>Direct Pass:</strong> You can show this QR code directly from this email on your phone at the entry desk. No extra download needed!
                    </span>
                </div>
            </div>
        </div>
    `;

    const htmlBody = `
        <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${userName}</strong>,</p>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
            ${isExistingAccount
                ? `You have been registered for <strong>${campTitle}</strong> (Camp: <strong>${trackName}</strong>) by your Center Manager.`
                : `Welcome to <strong>VOICE Gurukul</strong>! Your account has been registered and verified by your Center Manager for <strong>${campTitle}</strong> (Camp: <strong>${trackName}</strong>).`
            }
        </p>

        <!-- Registration Details Card -->
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 22px; margin: 25px 0;">
            <h4 style="margin: 0 0 14px 0; color: #475569; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px;">
                ${isExistingAccount ? 'Registration Details' : 'Account & Registration Details'}
            </h4>
            <table style="width: 100%; border-collapse: collapse;">
                ${detailRow('Participant Name', userName)}
                ${detailRow('Camp Event', campTitle)}
                ${detailRow('Camp', trackName)}
                ${detailRow('Center & Temple', `${centerName} • ${templeName}`)}
                ${!isExistingAccount ? detailRow('Login Email', userEmail) : ''}
                ${!isExistingAccount && tempPassword ? detailRow('Temporary Password', tempPassword, true) : ''}
                ${detailRow('Account Status', 'Approved & Active')}
            </table>
        </div>

        <!-- EMBEDDED DIGITAL CAMP PASS -->
        ${embeddedPassHtml}

        ${!isExistingAccount ? `
            <div style="background-color: #fffbeb; border: 1px solid #fef3c7; border-radius: 10px; padding: 14px 18px; margin-bottom: 25px;">
                <p style="margin: 0; font-size: 13px; color: #92400e; line-height: 1.5;">
                    <strong>Security Notice:</strong> Please use the temporary password above to log in to your account. You can update your password and fill your sadhana profile anytime from your profile settings.
                </p>
            </div>
        ` : ''}

        <!-- STANDARD PASS & ENTRY GUIDELINES NOTICE -->
        <div style="background-color: #f0fdf4; border: 1.5px solid #bbf7d0; border-radius: 12px; padding: 18px 20px; margin: 25px 0;">
            <h4 style="margin: 0 0 10px 0; color: #166534; font-size: 13.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em;">
                🎟️ Important Camp Entry &amp; Pass Guidelines
            </h4>
            <ul style="margin: 0; padding-left: 20px; color: #14532d; font-size: 13.5px; line-height: 1.65;">
                <li style="margin-bottom: 6px;">
                    <strong>Bring Your Pass:</strong> While coming to the camp, please bring your Camp Pass with you — <strong>either as a printed physical copy or a digital pass on your smartphone</strong>.
                </li>
                <li>
                    <strong>QR Code Verification:</strong> The QR code on your pass will be scanned at the registration desk for <strong>issuing your entry wristband</strong> and at the <strong>Prasadam hall</strong> for meal token scanning.
                </li>
            </ul>
        </div>

        <!-- CUSTOM NOTICE IF CONFIGURED BY ADMIN -->
        ${customNoticeHtml}

        <!-- CUSTOM ACTION LINKS & WHATSAPP GROUPS IF CONFIGURED -->
        ${customLinksHtml}

        <p style="font-size: 14px; color: #64748b; line-height: 1.5;">
            You can access your camp passes, download digital ID cards, track your daily sadhana, and stay connected with your center.
        </p>

        <div style="text-align: center; margin: 35px 0;">
            <a href="${isExistingAccount ? campPassUrl : loginUrl}" style="background: linear-gradient(135deg, #ea580c 0%, #d97706 100%); color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 700; display: inline-block; font-size: 15px; box-shadow: 0 4px 6px -1px rgba(234, 88, 12, 0.2);">
                ${isExistingAccount ? 'View Camp Passes' : 'Log In to VOICE Gurukul'}
            </a>
        </div>
    `;

    const htmlContent = getEmailWrapper(isExistingAccount ? 'Camp Registration' : 'Welcome to VOICE Gurukul', htmlBody);

    return await dispatchEmail({
        to: userEmail,
        subject: subject,
        html: htmlContent,
    });
}

/**
 * Dispatches automated, mobile-responsive confirmation & appreciation emails when a donation is captured:
 * 1. To Donor: Warm greeting, offering summary, and divine blessing from Sri Sri Radha Vrindavan Chandra, Jagganath Baladev Subadra, Gaur Nitai, Balaji.
 * 2. To On-The-Behalf Devotee: Notification highlighting collector name, donor info, amount, and blessing.
 * 3. To Collector: Seva appreciation highlighting donor info, amount, and encouragement blessing.
 */
export async function sendDonationCapturedEmails(
    orderIdOrTxnid: string,
    paymentId?: string
): Promise<{ success: boolean; error?: string }> {
    try {
        if (!orderIdOrTxnid) return { success: false, error: 'Missing orderId/txnid' };

        // 1. Fetch donation record from database
        const donationRes = await pool.query(
            `SELECT * FROM donations WHERE txnid = $1 OR id = $1 LIMIT 1`,
            [orderIdOrTxnid]
        );

        if (!donationRes.rows || donationRes.rows.length === 0) {
            console.warn(`[Donation Email] No donation found for txnid/id: ${orderIdOrTxnid}`);
            return { success: false, error: 'Donation not found' };
        }

        const donation = donationRes.rows[0];

        // 2. Prevent duplicate email sending (idempotency between webhooks & frontend verify)
        let metadata: any = {};
        try {
            metadata = typeof donation.metadata === 'object' && donation.metadata !== null
                ? donation.metadata
                : JSON.parse(donation.metadata || '{}');
        } catch {
            metadata = {};
        }

        if (metadata.emails_sent) {
            console.log(`[Donation Email] Emails already dispatched for donation ${donation.id} (${donation.txnid}). Skipping.`);
            return { success: true };
        }

        // Mark emails_sent immediately to avoid race conditions
        metadata.emails_sent = true;
        metadata.emails_sent_at = new Date().toISOString();
        await pool.query(
            `UPDATE donations SET metadata = $1 WHERE id = $2`,
            [JSON.stringify(metadata), donation.id]
        );

        const donorName = (donation.donor_name || 'Generous Donor').trim();
        const donorEmail = donation.donor_email?.trim() || '';
        const donorMobile = donation.donor_mobile?.trim() || '';
        const amount = Number(donation.amount || 0);
        const amountFormatted = `₹${amount.toLocaleString('en-IN')}`;
        const paymentIdToDisplay = paymentId || donation.payment_id || donation.txnid || 'Confirmed';
        const paymentFor = metadata.payment_for || donation.payment_for || 'Sacred Offering';

        const createdAtDate = donation.created_at ? new Date(donation.created_at) : new Date();
        const dateFormatted = createdAtDate.toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });

        // 3. Resolve Collector information (tag_user_id)
        let collectorName = metadata.collector?.name || '';
        let collectorEmail = metadata.collector?.email || '';
        let collectorCenter = donation.center || metadata.collector?.parent_center || metadata.collector?.current_center || '';
        let collectorTemple = donation.temple || metadata.collector?.parent_temple || metadata.collector?.current_temple || '';

        if (donation.tag_user_id) {
            try {
                const userRes = await pool.query(
                    `SELECT id, name, email, phone, current_center, parent_center, other_center, other_parent_center, center, current_temple, parent_temple, temple FROM users WHERE id = $1 LIMIT 1`,
                    [donation.tag_user_id]
                );
                if (userRes.rows.length > 0) {
                    const u = userRes.rows[0];
                    if (u.name) collectorName = u.name;
                    if (u.email) collectorEmail = u.email;
                    if (!collectorCenter) {
                        collectorCenter = u.current_center || u.parent_center || u.center || '';
                    }
                    if (!collectorTemple) {
                        collectorTemple = u.current_temple || u.parent_temple || u.temple || '';
                    }
                }
            } catch (err) {
                console.error('[Donation Email] Error fetching collector devotee:', err);
            }
        }
        if (!collectorName) collectorName = 'VOICE Devotee';

        // 4. Resolve On-Behalf Devotee
        let behalfName = donation.on_behalf_of_name || metadata.on_behalf_of?.name || '';
        let behalfEmail = '';
        const behalfId = donation.on_behalf_of_id || metadata.on_behalf_of?.id;

        if (behalfId) {
            try {
                const behalfRes = await pool.query(
                    `SELECT id, name, email FROM users WHERE id = $1 LIMIT 1`,
                    [behalfId]
                );
                if (behalfRes.rows.length > 0) {
                    const bu = behalfRes.rows[0];
                    if (bu.name) behalfName = bu.name;
                    if (bu.email) behalfEmail = bu.email;
                }
            } catch (err) {
                console.error('[Donation Email] Error fetching on-behalf devotee:', err);
            }
        }

        // 5. Resolve Center Manager (Project Manager of the center)
        let managerName = 'Center Project Manager';
        let managerEmail = '';

        if (collectorCenter && collectorCenter !== 'None' && collectorCenter !== 'General') {
            try {
                const centerRes = await pool.query(
                    `SELECT project_manager_id, project_manager_name, acting_manager_id, acting_manager_name FROM centers WHERE LOWER(name) = LOWER($1) LIMIT 1`,
                    [collectorCenter]
                );
                if (centerRes.rows.length > 0) {
                    const c = centerRes.rows[0];
                    const pmId = c.project_manager_id || c.acting_manager_id;
                    if (c.project_manager_name) managerName = c.project_manager_name;
                    else if (c.acting_manager_name) managerName = c.acting_manager_name;

                    if (pmId) {
                        const pmRes = await pool.query(`SELECT name, email FROM users WHERE id = $1 LIMIT 1`, [pmId]);
                        if (pmRes.rows.length > 0) {
                            if (pmRes.rows[0].name) managerName = pmRes.rows[0].name;
                            if (pmRes.rows[0].email) managerEmail = pmRes.rows[0].email;
                        }
                    }
                }
            } catch (err) {
                console.error('[Donation Email] Error fetching center manager:', err);
            }
        }

        // Shared responsive detail row
        const detailRow = (label: string, value: string, isHighlight = false) => `
            <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; color: #64748b; font-size: 13.5px; width: 40%; vertical-align: top;">${label}</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; color: ${isHighlight ? '#0284c7' : '#0f172a'}; font-size: 13.5px; font-weight: 700; ${isHighlight ? 'font-size: 15px;' : ''} vertical-align: top;">${value}</td>
            </tr>
        `;

        // Divine Blessing block
        const divineBlessingBlock = `
            <div style="background: linear-gradient(135deg, #f0fdf4 0%, #e0f2fe 100%); border: 1.5px solid #bae6fd; border-radius: 14px; padding: 18px 20px; margin: 24px 0;">
                <div style="font-size: 12.5px; font-weight: 800; color: #0284c7; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em;">
                    🙏 Divine Blessings &amp; Prayers
                </div>
                <p style="margin: 0; font-size: 14px; color: #0f172a; line-height: 1.7; font-weight: 500;">
                    May <strong>Sri Sri Radha Vrindavan Chandra, Jagganath Baladev Subadra, Sri Sri Gaur Nitai, and Balaji Bhagavan</strong> bestow eternal blessings, divine peace, and auspiciousness upon you and your family.
                </p>
            </div>
        `;

        // -------------------------------------------------------------
        // 1. EMAIL TO DONOR: Warm Greeting, Offering Summary & Blessings
        // -------------------------------------------------------------
        if (donorEmail && donorEmail.includes('@')) {
            const donorSubject = `Heartfelt Gratitude for Your Sacred Offering - VOICE Gurukul`;
            const donorBody = `
                <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${donorName}</strong>,</p>
                <p style="font-size: 15px; color: #334155; line-height: 1.6;">
                    Please accept our respectful greetings. We acknowledge with deep spiritual gratitude the receipt of your kind and generous offering towards the devotional, cultural, and youth-upliftment activities of <strong>VOICE Gurukul</strong>.
                </p>

                <!-- Contribution Summary Card -->
                <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 22px; margin: 24px 0;">
                    <h4 style="margin: 0 0 14px 0; color: #0284c7; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px;">
                        Offering Summary
                    </h4>
                    <table style="width: 100%; border-collapse: collapse;">
                        ${detailRow('Donor Name', donorName)}
                        ${detailRow('Amount Received', amountFormatted, true)}
                        ${detailRow('Seva / Scheme', paymentFor)}
                        ${detailRow('Payment Ref / ID', paymentIdToDisplay)}
                        ${detailRow('Date & Time', dateFormatted)}
                        ${detailRow('Payment Status', 'Successful (Captured)')}
                    </table>
                </div>

                ${divineBlessingBlock}

                <p style="font-size: 14px; color: #475569; line-height: 1.6;">
                    Your selfless contribution plays a vital role in our ongoing mission to impart timeless spiritual wisdom and values to society. Thank you for your noble dedication.
                </p>

                <p style="font-size: 14px; color: #334155; margin-top: 25px; line-height: 1.6;">
                    With gratitude and prayers in Lord Krishna's service,<br/>
                    <strong>${managerName}</strong><br/>
                    <span style="font-size: 13px; color: #64748b;">VOICE Gurukul${collectorCenter ? ` • ${collectorCenter}` : ''}</span>
                </p>
            `;

            await dispatchEmail({
                to: donorEmail,
                subject: donorSubject,
                html: getEmailWrapper('Sacred Offering Acknowledged', donorBody),
                from: SENDER_EMAIL,
                replyTo: managerEmail || 'manager@voicepune.com',
            });
        }

        // -------------------------------------------------------------
        // 2. EMAIL TO ON-THE-BEHALF DEVOTEE
        // (Greeting + Collector Name + Donor info + Divine Blessing)
        // -------------------------------------------------------------
        const hasDistinctBehalf = behalfEmail && behalfEmail.toLowerCase() !== collectorEmail?.toLowerCase();

        if (behalfEmail && behalfEmail.includes('@')) {
            const behalfSubject = `New Offering Received on Your Behalf: ${amountFormatted} from ${donorName}`;
            const behalfBody = `
                <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${behalfName}</strong>,</p>
                <p style="font-size: 15px; color: #334155; line-height: 1.6;">
                    Please accept our humble obeisances. All glories to Srila Prabhupada.
                </p>
                <p style="font-size: 15px; color: #334155; line-height: 1.6;">
                    A pious donor has kindly contributed a sacred offering <strong>on your behalf</strong> for the VOICE Gurukul mission.
                </p>

                <!-- Details Card with Collector Highlighted -->
                <div style="background-color: #f8fafc; border: 1.5px solid #0284c7; border-radius: 14px; padding: 22px; margin: 24px 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 10px; margin-bottom: 14px;">
                        <span style="font-size: 13px; font-weight: 800; color: #0284c7; text-transform: uppercase; letter-spacing: 0.05em;">Offering Details</span>
                        <span style="background-color: #0284c7; color: #ffffff; font-size: 11px; font-weight: 800; padding: 3px 10px; border-radius: 20px; text-transform: uppercase;">On Your Behalf</span>
                    </div>
                    <table style="width: 100%; border-collapse: collapse;">
                        ${detailRow('Collected By (Devotee)', collectorName, true)}
                        ${detailRow('Donor Name', donorName)}
                        ${detailRow('Offering Amount', amountFormatted, true)}
                        ${donorMobile ? detailRow('Donor Mobile', donorMobile) : ''}
                        ${donorEmail ? detailRow('Donor Email', donorEmail) : ''}
                        ${detailRow('Seva / Scheme', paymentFor)}
                        ${detailRow('Date & Time', dateFormatted)}
                    </table>
                </div>

                <div style="background: linear-gradient(135deg, #f0fdf4 0%, #e0f2fe 100%); border: 1.5px solid #bae6fd; border-radius: 14px; padding: 18px 20px; margin: 24px 0;">
                    <div style="font-size: 12.5px; font-weight: 800; color: #0284c7; margin-bottom: 6px; text-transform: uppercase;">
                        🙏 Devotional Appreciation &amp; Prayers
                    </div>
                    <p style="margin: 0; font-size: 14px; color: #0f172a; line-height: 1.7; font-weight: 500;">
                        Thank you for inspiring souls and spreading auspiciousness. May <strong>Sri Sri Radha Vrindavan Chandra, Jagganath Baladev Subadra, Sri Sri Gaur Nitai, and Balaji Bhagavan</strong> bestow eternal blessings, divine peace, and auspiciousness upon you and your family.
                    </p>
                </div>
            `;

            await dispatchEmail({
                to: behalfEmail,
                subject: behalfSubject,
                html: getEmailWrapper('Donation Received on Your Behalf', behalfBody),
                from: SENDER_EMAIL,
                replyTo: 'manager@voicepune.com',
            });
        }

        // -------------------------------------------------------------
        // 3. EMAIL TO WHO HAS COLLECTED (COLLECTOR)
        // (Greeting + Donor info + Seva Encouragement & Blessing)
        // -------------------------------------------------------------
        if (collectorEmail && collectorEmail.includes('@')) {
            const collectorSubject = `Donation Received via Your Link: ${amountFormatted} from ${donorName}`;
            const collectorBody = `
                <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${collectorName}</strong>,</p>
                <p style="font-size: 15px; color: #334155; line-height: 1.6;">
                    Please accept our humble obeisances. All glories to Srila Prabhupada.
                </p>
                <p style="font-size: 15px; color: #334155; line-height: 1.6;">
                    A new donation offering has been successfully received through your seva link!
                </p>

                <!-- Details Card -->
                <div style="background-color: #f8fafc; border: 1.5px solid #0284c7; border-radius: 14px; padding: 22px; margin: 24px 0;">
                    <h4 style="margin: 0 0 14px 0; color: #0284c7; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px;">
                        Donation &amp; Donor Information
                    </h4>
                    <table style="width: 100%; border-collapse: collapse;">
                        ${detailRow('Donor Name', donorName)}
                        ${detailRow('Offering Amount', amountFormatted, true)}
                        ${behalfName && behalfName !== collectorName ? detailRow('Collected On Behalf Of', behalfName) : ''}
                        ${donorMobile ? detailRow('Donor Mobile', donorMobile) : ''}
                        ${donorEmail ? detailRow('Donor Email', donorEmail) : ''}
                        ${detailRow('Seva / Scheme', paymentFor)}
                        ${detailRow('Date & Time', dateFormatted)}
                    </table>
                </div>

                <div style="background: linear-gradient(135deg, #f0fdf4 0%, #e0f2fe 100%); border: 1.5px solid #bae6fd; border-radius: 14px; padding: 18px 20px; margin: 24px 0;">
                    <div style="font-size: 12.5px; font-weight: 800; color: #0284c7; margin-bottom: 6px; text-transform: uppercase;">
                        🌟 Seva Encouragement &amp; Blessings
                    </div>
                    <p style="margin: 0; font-size: 14px; color: #0f172a; line-height: 1.7; font-weight: 500;">
                        Thank you for your dedicated enthusiasm and endeavor in reaching out and engaging souls in the service of Lord Krishna. May <strong>Sri Sri Radha Vrindavan Chandra, Jagganath Baladev Subadra, Sri Sri Gaur Nitai, and Balaji Bhagavan</strong> bestow eternal blessings, divine peace, and auspiciousness upon you and your family.
                    </p>
                </div>
            `;

            await dispatchEmail({
                to: collectorEmail,
                subject: collectorSubject,
                html: getEmailWrapper('Donation Received via Your Link', collectorBody),
                from: SENDER_EMAIL,
                replyTo: 'manager@voicepune.com',
            });
        }

        return { success: true };
    } catch (err: any) {
        console.error('[Donation Email] Error in sendDonationCapturedEmails:', err);
        return { success: false, error: err.message };
    }
}

/**
 * Sends an acknowledgment email to the POC / submitter when an offline transfer (ITT / IDT)
 * has been submitted and is awaiting administrative verification.
 */
export async function sendCampTransferPendingPocEmail(params: {
    pocEmail: string;
    pocName: string;
    campTitle: string;
    participantCount: number;
    paymentMethod: string;
    transactionRef?: string;
    totalAmount: number;
    centerName?: string;
    templeName?: string;
    emailInstructions?: string;
    emailLinks?: Array<{ id?: string; title: string; url: string; type?: string }>;
}) {
    const {
        pocEmail,
        pocName,
        campTitle,
        participantCount,
        paymentMethod,
        transactionRef,
        totalAmount,
        centerName,
        templeName,
        emailInstructions,
        emailLinks = [],
    } = params;

    const paymentLabel = paymentMethod === 'INTER_TEMPLE_TRANSFER' || paymentMethod === 'ITT'
        ? 'ISKCON to ISKCON Transfer (ITT)'
        : (paymentMethod === 'IDT' ? 'Department Transfer (IDT)' : paymentMethod);

    const subject = `Transfer Submitted (Pending Verification): ${campTitle} [${participantCount} Participant(s)]`;

    const htmlBody = `
        <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${pocName}</strong>,</p>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
            Thank you for submitting registrations for <strong>${campTitle}</strong>. Your offline transfer details have been recorded and are currently awaiting administrative review and bank reconciliation.
        </p>

        <div style="background-color: #fffbeb; border: 1.5px solid #fde68a; border-radius: 12px; padding: 20px; margin: 25px 0;">
            <div style="display: flex; align-items: center; margin-bottom: 12px;">
                <span style="font-size: 13px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.05em;">
                    ⏳ Status: Pending Admin Verification
                </span>
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                    <td style="padding: 6px 0; color: #78350f; font-weight: 600; width: 40%;">Event:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${campTitle}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #78350f; font-weight: 600;">Participants:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${participantCount} Devotee(s)</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #78350f; font-weight: 600;">Payment Mode:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${paymentLabel}</td>
                </tr>
                ${transactionRef ? `
                <tr>
                    <td style="padding: 6px 0; color: #78350f; font-weight: 600;">Reference / UTR:</td>
                    <td style="padding: 6px 0; color: #b45309; font-weight: 800; font-family: monospace;">${transactionRef}</td>
                </tr>
                ` : ''}
                <tr>
                    <td style="padding: 6px 0; color: #78350f; font-weight: 600;">Total Amount:</td>
                    <td style="padding: 6px 0; color: #047857; font-weight: 800; font-size: 15px;">₹${totalAmount.toLocaleString('en-IN')}</td>
                </tr>
                ${centerName ? `
                <tr>
                    <td style="padding: 6px 0; color: #78350f; font-weight: 600;">Center:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${centerName}${templeName ? ` • ${templeName}` : ''}</td>
                </tr>
                ` : ''}
            </table>
        </div>

        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px 20px; margin: 25px 0;">
            <h4 style="margin: 0 0 8px 0; color: #334155; font-size: 13.5px; font-weight: 800; text-transform: uppercase;">
                📋 What Happens Next?
            </h4>
            <p style="margin: 0; font-size: 13.5px; color: #64748b; line-height: 1.6;">
                1. Our accounts team will reconcile the transaction UTR with the bank statement.<br/>
                2. As soon as the transfer is verified and approved, <strong>each registered participant will automatically receive their official Camp Digital Pass &amp; account details</strong> via email.<br/>
                3. If there are any discrepancies, the administration will contact you at this email address.
            </p>
        </div>

        ${(emailInstructions || (Array.isArray(emailLinks) && emailLinks.length > 0)) ? `
        <div style="background-color: #f0fdf4; border: 1.5px solid #bbf7d0; border-radius: 12px; padding: 18px 20px; margin: 22px 0;">
            <h4 style="margin: 0 0 10px 0; color: #166534; font-size: 13.5px; font-weight: 800; text-transform: uppercase;">
                Important Links &amp; Instructions
            </h4>
            ${emailInstructions ? `<p style="margin: 0 0 12px 0; font-size: 13.5px; color: #14532d; line-height: 1.6; white-space: pre-line;">${emailInstructions}</p>` : ''}
            ${Array.isArray(emailLinks) && emailLinks.length > 0 ? emailLinks.map((lnk) => `
                <div style="margin: 6px 0;">
                    <a href="${lnk.url}" target="_blank" style="display: inline-block; background-color: ${String(lnk.type || '').toLowerCase().includes('whatsapp') ? '#16a34a' : '#2563eb'}; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 700; padding: 9px 14px; border-radius: 8px;">
                        ${lnk.title}
                    </a>
                </div>
            `).join('') : ''}
        </div>
        ` : ''}

        <p style="font-size: 14px; color: #64748b; line-height: 1.5;">
            Thank you for your dedicated service and cooperation.
        </p>
    `;

    const htmlContent = getEmailWrapper('Transfer Under Review', htmlBody);

    return await dispatchEmail({
        to: pocEmail,
        subject: subject,
        html: htmlContent,
    });
}

/**
 * Sends a notification email to the POC / submitter when an offline transfer (ITT / IDT)
 * has been rejected by the camp administration.
 */
export async function sendCampTransferRejectedPocEmail(params: {
    pocEmail: string;
    pocName: string;
    campTitle: string;
    participantCount: number;
    paymentMethod: string;
    transactionRef?: string;
    rejectionReason: string;
}) {
    const {
        pocEmail,
        pocName,
        campTitle,
        participantCount,
        paymentMethod,
        transactionRef,
        rejectionReason
    } = params;

    const paymentLabel = paymentMethod === 'INTER_TEMPLE_TRANSFER' || paymentMethod === 'ITT'
        ? 'ISKCON to ISKCON Transfer (ITT)'
        : (paymentMethod === 'IDT' ? 'Department Transfer (IDT)' : paymentMethod);

    const subject = `Transfer Verification Update: ${campTitle} [Action Required]`;

    const htmlBody = `
        <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${pocName}</strong>,</p>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
            We are writing to update you regarding the offline transfer submitted for <strong>${campTitle}</strong> (${participantCount} participant(s)).
        </p>

        <div style="background-color: #fef2f2; border: 1.5px solid #fecaca; border-radius: 12px; padding: 20px; margin: 25px 0;">
            <div style="display: flex; align-items: center; margin-bottom: 12px;">
                <span style="font-size: 13px; font-weight: 800; color: #991b1b; text-transform: uppercase; letter-spacing: 0.05em;">
                    ❌ Status: Transfer Not Approved
                </span>
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                    <td style="padding: 6px 0; color: #991b1b; font-weight: 600; width: 40%;">Event:</td>
                    <td style="padding: 6px 0; color: #450a0a; font-weight: 700;">${campTitle}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #991b1b; font-weight: 600;">Payment Mode:</td>
                    <td style="padding: 6px 0; color: #450a0a; font-weight: 700;">${paymentLabel}</td>
                </tr>
                ${transactionRef ? `
                <tr>
                    <td style="padding: 6px 0; color: #991b1b; font-weight: 600;">Reference / UTR:</td>
                    <td style="padding: 6px 0; color: #450a0a; font-weight: 800; font-family: monospace;">${transactionRef}</td>
                </tr>
                ` : ''}
                <tr>
                    <td style="padding: 6px 0; color: #991b1b; font-weight: 600; vertical-align: top;">Reason:</td>
                    <td style="padding: 6px 0; color: #b91c1c; font-weight: 800;">${rejectionReason || 'Transfer could not be verified in the bank statement.'}</td>
                </tr>
            </table>
        </div>

        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px 20px; margin: 25px 0;">
            <h4 style="margin: 0 0 8px 0; color: #334155; font-size: 13.5px; font-weight: 800; text-transform: uppercase;">
                Need Help?
            </h4>
            <p style="margin: 0; font-size: 13.5px; color: #64748b; line-height: 1.6;">
                Please verify your bank transaction details or receipt, or contact the Camp Administration at manager@voicepune.com to resolve this issue and re-submit your registrations.
            </p>
        </div>
    `;

    const htmlContent = getEmailWrapper('Transfer Update', htmlBody);

    return await dispatchEmail({
        to: pocEmail,
        subject: subject,
        html: htmlContent,
    });
}

export async function sendCampTransferCorrectionEmail(params: {
    pocEmail: string;
    pocName: string;
    campTitle: string;
    participantCount: number;
    paymentMethod: string;
    transactionRef?: string;
    correctionReason: string;
    campDashboardUrl?: string;
}) {
    const {
        pocEmail,
        pocName,
        campTitle,
        participantCount,
        paymentMethod,
        transactionRef,
        correctionReason,
        campDashboardUrl = 'https://voicegurukul.com/dashboard/camp'
    } = params;

    const paymentLabel = paymentMethod === 'INTER_TEMPLE_TRANSFER' || paymentMethod === 'ITT'
        ? 'ISKCON to ISKCON Transfer (ITT)'
        : (paymentMethod === 'IDT' ? 'Department Transfer (IDT)' : paymentMethod);

    const subject = `Correction Needed: ${campTitle} Transfer Details [Seats Preserved]`;

    const htmlBody = `
        <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${pocName}</strong>,</p>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
            Our accounts team reviewed your <strong>${paymentLabel}</strong> submission for <strong>${campTitle}</strong> (${participantCount} participant(s)) and needs a quick correction before approving it.
        </p>

        <div style="background-color: #fffbeb; border: 1.5px solid #fcd34d; border-radius: 12px; padding: 20px; margin: 22px 0;">
            <div style="margin-bottom: 12px;">
                <span style="font-size: 13px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.05em;">
                    ✏️ Status: Sent Back for Correction (Seats &amp; Prasadam Preserved)
                </span>
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600; width: 38%;">Camp Event:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${campTitle}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600;">Payment Mode:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${paymentLabel}</td>
                </tr>
                ${transactionRef ? `
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600;">Submitted Ref / UTR:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 800; font-family: monospace;">${transactionRef}</td>
                </tr>
                ` : ''}
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600; vertical-align: top;">Correction Note:</td>
                    <td style="padding: 6px 0; color: #b45309; font-weight: 800;">${correctionReason}</td>
                </tr>
            </table>
        </div>

        <p style="font-size: 14px; color: #334155; line-height: 1.6;">
            <strong>Good news:</strong> Your devotees&apos; accommodation and prasadam spots are still reserved as <strong>Pending</strong>. You do <strong>not</strong> need to re-register from the beginning. Simply click below to update your payment or basic details and resubmit:
        </p>

        <div style="text-align: center; margin: 24px 0;">
            <a href="${campDashboardUrl}" style="display: inline-block; background-color: #d97706; color: #ffffff; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 10px; text-decoration: none;">
                Edit &amp; Resubmit Details
            </a>
        </div>
    `;

    const htmlContent = getEmailWrapper('Correction Requested', htmlBody);

    return await dispatchEmail({
        to: pocEmail,
        subject: subject,
        html: htmlContent,
    });
}

export async function sendCampAccommodationCorrectionEmail(params: {
    pocEmail: string;
    pocName: string;
    campTitle: string;
    participantCount: number;
    alreadyPaidAmount: number;
    paymentMethod: string;
    paymentStatus: string;
    correctionReason: string;
    campDashboardUrl?: string;
}) {
    const {
        pocEmail,
        pocName,
        campTitle,
        participantCount,
        alreadyPaidAmount,
        paymentMethod,
        paymentStatus,
        correctionReason,
        campDashboardUrl = 'https://voicegurukul.com/dashboard/camp'
    } = params;

    const paymentLabel = paymentMethod === 'INTER_TEMPLE_TRANSFER' || paymentMethod === 'ITT'
        ? 'ISKCON to ISKCON Transfer (ITT)'
        : (paymentMethod === 'IDT' ? 'Department Transfer (IDT)' : paymentMethod);
    const paymentStateNote = paymentStatus === 'completed'
        ? 'Verified & Credited'
        : 'Submitted (Preserved & Credited)';

    const subject = `Accommodation Update Required: ${campTitle} (${participantCount} Devotee${participantCount !== 1 ? 's' : ''})`;

    const htmlBody = `
        <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${pocName}</strong>,</p>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
            Our camp accommodation team reviewed your registration for <strong>${campTitle}</strong> (${participantCount} participant(s)) and needs you to update the accommodation selection before passes can be issued.
        </p>

        <div style="background-color: #fffbeb; border: 1.5px solid #fcd34d; border-radius: 12px; padding: 20px; margin: 22px 0;">
            <div style="margin-bottom: 12px;">
                <span style="font-size: 13px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.05em;">
                    🏨 Accommodation Correction Requested
                </span>
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600; width: 38%;">Camp Event:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${campTitle}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600;">Already Paid / Submitted:</td>
                    <td style="padding: 6px 0; color: #065f46; font-weight: 800;">₹${Number(alreadyPaidAmount || 0).toLocaleString('en-IN')} (${paymentLabel} • ${paymentStateNote})</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600; vertical-align: top;">Admin Review Note:</td>
                    <td style="padding: 6px 0; color: #b45309; font-weight: 800;">${correctionReason}</td>
                </tr>
            </table>
        </div>

        <p style="font-size: 14px; color: #334155; line-height: 1.6;">
            <strong>Your payment is 100% safe:</strong> You do <strong>not</strong> need to re-register or pay the full amount again. Your devotees&apos; details are already pre-filled. Simply open your Camp Dashboard, switch their accommodation (e.g., to CV Accommodation), and pay <strong>only the remaining difference</strong> (if any).
        </p>

        <div style="text-align: center; margin: 24px 0;">
            <a href="${campDashboardUrl}" style="display: inline-block; background-color: #d97706; color: #ffffff; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 10px; text-decoration: none;">
                Update Accommodation &amp; Pay Balance
            </a>
        </div>
    `;

    const htmlContent = getEmailWrapper('Accommodation Update Required', htmlBody);

    return await dispatchEmail({
        to: pocEmail,
        subject: subject,
        html: htmlContent,
    });
}

export async function sendCampExtensionAllowedEmail(params: {
    userEmail: string;
    participantName: string;
    participantNames?: string[];
    campTitle: string;
    currentFirstMealDate?: string;
    currentFirstMealType?: string;
    currentLastMealDate?: string;
    currentLastMealType?: string;
    campDashboardUrl?: string;
    mode?: 'extend' | 'modify';
}) {
    const {
        userEmail,
        participantName,
        participantNames,
        campTitle,
        currentFirstMealDate,
        currentFirstMealType,
        currentLastMealDate,
        currentLastMealType,
        campDashboardUrl = 'https://voicegurukul.com/dashboard/camp',
        mode = 'modify'
    } = params;

    const isModify = mode === 'modify';
    const isBatch = Array.isArray(participantNames) && participantNames.length > 1;
    const actionLabel = isModify ? 'Camp Date Modification' : 'Camp Date Extension';
    const buttonLabel = isModify ? 'Go to My Passes & Modify Dates' : 'Go to My Passes & Extend Dates';
    const subject = `${actionLabel} Enabled: ${campTitle}`;

    const htmlBody = `
        <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${participantName}</strong>,</p>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
            A Super Administrator has enabled <strong>${actionLabel}</strong> for ${isBatch ? `<strong>${participantNames!.length} registrations</strong>` : 'your registration'} in <strong>${campTitle}</strong>.
        </p>

        <div style="background-color: #f0fdf4; border: 1.5px solid #86efac; border-radius: 12px; padding: 20px; margin: 22px 0;">
            <div style="margin-bottom: 12px;">
                <span style="font-size: 13px; font-weight: 800; color: #166534; text-transform: uppercase; letter-spacing: 0.05em;">
                    &#10004; ${actionLabel} Approved
                </span>
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                    <td style="padding: 6px 0; color: #166534; font-weight: 600; width: 42%;">Camp Event:</td>
                    <td style="padding: 6px 0; color: #052e16; font-weight: 700;">${campTitle}</td>
                </tr>
                ${isBatch ? `
                <tr>
                    <td style="padding: 6px 0; color: #166534; font-weight: 600; vertical-align: top;">Participants (${participantNames!.length}):</td>
                    <td style="padding: 6px 0; color: #052e16; font-weight: 700;">${participantNames!.join(', ')}</td>
                </tr>
                ` : ''}
                ${currentFirstMealDate ? `
                <tr>
                    <td style="padding: 6px 0; color: #166534; font-weight: 600;">Current Check-in Meal:</td>
                    <td style="padding: 6px 0; color: #052e16; font-weight: 700;">${currentFirstMealDate} (${currentFirstMealType || 'Breakfast'})</td>
                </tr>
                ` : ''}
                ${currentLastMealDate ? `
                <tr>
                    <td style="padding: 6px 0; color: #166534; font-weight: 600;">Current Check-out Meal:</td>
                    <td style="padding: 6px 0; color: #052e16; font-weight: 700;">${currentLastMealDate} (${currentLastMealType || 'Dinner'})</td>
                </tr>
                ` : ''}
            </table>
        </div>

        <p style="font-size: 14px; color: #334155; line-height: 1.6;">
            ${isModify
                ? 'You can now visit <strong>My Passes</strong>, click <strong>Modify Dates</strong>, select one or multiple approved passes, and choose your updated dates &amp; meals. If you extend, you pay only the extra difference (with <strong>no late fee</strong>); if you reduce days, the price difference will automatically be submitted as a refund request for Accounts, and all passes will update immediately.'
                : 'You can now visit <strong>My Passes</strong>, click <strong>Extend Dates</strong> on your pass, choose your new dates &amp; meals, and pay only the extra difference (with <strong>no late fee</strong>). Your pass and QR code will update automatically after payment.'
            }
        </p>

        <div style="text-align: center; margin: 24px 0;">
            <a href="${campDashboardUrl}" style="display: inline-block; background-color: #059669; color: #ffffff; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 10px; text-decoration: none;">
                ${buttonLabel}
            </a>
        </div>
    `;

    const htmlContent = getEmailWrapper(`${actionLabel} Enabled`, htmlBody);

    return await dispatchEmail({
        to: userEmail,
        subject,
        html: htmlContent,
    });
}

export async function sendCampDateReductionConfirmationEmail(params: {
    userEmail: string;
    participantName: string;
    campTitle: string;
    participantCount: number;
    previousSummary: string;
    newSummary: string;
    oldTotal: number;
    newTotal: number;
    refundAmount: number;
    campDashboardUrl?: string;
}) {
    const {
        userEmail,
        participantName,
        campTitle,
        participantCount,
        previousSummary,
        newSummary,
        oldTotal,
        newTotal,
        refundAmount,
        campDashboardUrl = 'https://voicegurukul.com/dashboard/camp',
    } = params;

    const subject = `Camp Dates Modified & Pass Updated: ${campTitle}`;

    const htmlBody = `
        <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${participantName}</strong>,</p>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
            Your camp dates for <strong>${participantCount} pass${participantCount > 1 ? 'es' : ''}</strong> in <strong>${campTitle}</strong> have been updated and your digital pass(es) &amp; QR code(s) now reflect the revised schedule.
        </p>

        <div style="background-color: #f8fafc; border: 1.5px solid #cbd5e1; border-radius: 12px; padding: 18px; margin: 20px 0;">
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                    <td style="padding: 6px 0; color: #475569; font-weight: 600; width: 42%;">Previous Dates:</td>
                    <td style="padding: 6px 0; color: #0f172a; font-weight: 600;">${previousSummary}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #475569; font-weight: 600;">Updated Dates:</td>
                    <td style="padding: 6px 0; color: #059669; font-weight: 800;">${newSummary}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #475569; font-weight: 600;">Previously Paid:</td>
                    <td style="padding: 6px 0; color: #0f172a; font-weight: 700;">&#8377;${oldTotal.toLocaleString('en-IN')}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #475569; font-weight: 600;">Revised Camp Fee:</td>
                    <td style="padding: 6px 0; color: #0f172a; font-weight: 700;">&#8377;${newTotal.toLocaleString('en-IN')}</td>
                </tr>
                ${refundAmount > 0 ? `
                <tr>
                    <td style="padding: 6px 0; color: #b45309; font-weight: 700;">Refund Requested:</td>
                    <td style="padding: 6px 0; color: #b45309; font-weight: 900;">&#8377;${refundAmount.toLocaleString('en-IN')} (Pending Accounts Payout)</td>
                </tr>
                ` : ''}
            </table>
        </div>

        <div style="text-align: center; margin: 24px 0;">
            <a href="${campDashboardUrl}" style="display: inline-block; background-color: #059669; color: #ffffff; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 10px; text-decoration: none;">
                View Updated Pass(es)
            </a>
        </div>
    `;

    const htmlContent = getEmailWrapper('Camp Dates Updated', htmlBody);
    return await dispatchEmail({
        to: userEmail,
        subject,
        html: htmlContent,
    });
}

export async function sendCampSpotRegistrationInviteEmail(params: {
    userEmail: string;
    participantName: string;
    campTitle: string;
    campStartDate?: string;
    campEndDate?: string;
    campVenue?: string;
    campDashboardUrl?: string;
    lateFee?: number;
}) {
    const {
        userEmail,
        participantName,
        campTitle,
        campStartDate,
        campEndDate,
        campVenue,
        campDashboardUrl = 'https://voicegurukul.com/dashboard/camp',
        lateFee = 0,
    } = params;

    const subject = `Spot Registration Enabled: ${campTitle}`;

    const dateRange = campStartDate && campEndDate
        ? `${new Date(campStartDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} - ${new Date(campEndDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
        : '';

    const htmlBody = `
        <p style="margin-top: 0; font-size: 16px; color: #334155;">Hare Krishna <strong>${participantName}</strong>,</p>
        <p style="font-size: 15px; color: #334155; line-height: 1.6;">
            You have been granted <strong>Spot Registration</strong> access for <strong>${campTitle}</strong>.
        </p>

        <div style="background-color: #fffbeb; border: 1.5px solid #fcd34d; border-radius: 12px; padding: 20px; margin: 22px 0;">
            <div style="margin-bottom: 12px;">
                <span style="font-size: 13px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.05em;">
                    &#10004; Spot Registration Access Granted
                </span>
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600; width: 42%;">Camp Event:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${campTitle}</td>
                </tr>
                ${dateRange ? `
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600;">Dates:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${dateRange}</td>
                </tr>
                ` : ''}
                ${campVenue ? `
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600;">Venue:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${campVenue}</td>
                </tr>
                ` : ''}
                <tr>
                    <td style="padding: 6px 0; color: #92400e; font-weight: 600;">Allowed Email:</td>
                    <td style="padding: 6px 0; color: #451a03; font-weight: 700;">${userEmail}</td>
                </tr>
            </table>
        </div>

        <p style="font-size: 14px; color: #334155; line-height: 1.6;">
            Please log in using <strong>${userEmail}</strong> and open the Camp Dashboard to complete your registration.
            <strong>Note:</strong> Spot registration is strictly for your individual registration only (bulk registration is not permitted).${lateFee > 0 ? ` Configured late registration charges (₹${lateFee}) and applicable camp fees will apply.` : ''}
        </p>

        <div style="text-align: center; margin: 24px 0;">
            <a href="${campDashboardUrl}" style="display: inline-block; background-color: #d97706; color: #ffffff; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 10px; text-decoration: none;">
                Login &amp; Complete Spot Registration
            </a>
        </div>
    `;

    const htmlContent = getEmailWrapper('Spot Registration Enabled', htmlBody);

    return await dispatchEmail({
        to: userEmail,
        subject,
        html: htmlContent,
    });
}




