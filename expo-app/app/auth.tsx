import { useEffect, useRef, useState, type ReactNode } from "react";
import { router } from "expo-router";
import {
  View, Text, StyleSheet, ScrollView, Alert, Pressable, Image,
  KeyboardAvoidingView, Platform, Modal,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { authProxy, supabase } from "@/lib/supabase";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { useAuth } from "@/lib/auth-context";
import { Button, RealInput } from "@/components/ui";
import { palette, space } from "@/styles/theme";
import { Image as ExpoImage } from "expo-image";
import { useCompanyBranding } from "@/lib/company-branding";

type Mode = "signup" | "login";
type Step = "details" | "otp";
type AuthIconName = "user" | "phone" | "mail" | "lock";

function toEnglishDigits(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, (digit) =>
    String("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹".indexOf(digit) % 10),
  );
}

export default function AuthScreen() {
  const [mode, setMode] = useState<Mode>("signup");
  const [step, setStep] = useState<Step>("details");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [otp, setOtp] = useState("");
  const [legacyLinkVisible, setLegacyLinkVisible] = useState(false);
  const [legacyPassword, setLegacyPassword] = useState("");
  const [pendingPhoneChange, setPendingPhoneChange] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adminVisible, setAdminVisible] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminBusy, setAdminBusy] = useState(false);
  const tapCount = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { refresh } = useAuth();
  const { companyName, logoUrl, welcomeMessage, welcomeVisualUrl, welcomeVisualAnimated } = useCompanyBranding();

  useEffect(() => () => {
    if (tapTimer.current) clearTimeout(tapTimer.current);
  }, []);

  function handleLogoTap() {
    tapCount.current += 1;
    if (tapTimer.current) clearTimeout(tapTimer.current);
    if (tapCount.current >= 15) {
      tapCount.current = 0;
      tapTimer.current = null;
      setAdminVisible(true);
      return;
    }
    tapTimer.current = setTimeout(() => {
      tapCount.current = 0;
      tapTimer.current = null;
    }, 5000);
  }

  function changeMode(next: Mode) {
    setMode(next);
    setStep("details");
    setOtp("");
    setLegacyLinkVisible(false);
    setLegacyPassword("");
    setPendingPhoneChange(false);
  }

  async function sendOtp() {
    if (busy) return;
    const normalized = normalizePhone(toEnglishDigits(phone));
    if (!isValidPhone(normalized)) {
      Alert.alert("رقم الهاتف غير صحيح", "أدخل رقم هاتف عراقي صحيح يبدأ بـ 07.");
      return;
    }
    const contactEmail = email.trim().toLowerCase();
    if (mode === "signup") {
      if (name.trim().length < 2) {
        Alert.alert("الاسم مطلوب", "أدخل الاسم الكامل قبل إرسال رمز التحقق.");
        return;
      }
      if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
        Alert.alert("البريد غير صحيح", "راجع البريد الإلكتروني أو اتركه فارغاً.");
        return;
      }
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        phone: normalized,
        options: {
          shouldCreateUser: mode === "signup",
          data: mode === "signup"
            ? { phone: normalized, full_name: name.trim(), contact_email: contactEmail || null }
            : { phone: normalized },
        },
      });
      if (error) throw error;
      setPhone(normalized);
      setOtp("");
      setStep("otp");
      Alert.alert("تم إرسال الرمز", "أرسلنا رمز التحقق برسالة نصية إلى رقم هاتفك.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "تعذّر إرسال رمز التحقق.";
      Alert.alert(
        "تعذّر إرسال الرمز",
        /sms|phone provider|not configured|provider/i.test(message)
          ? "خدمة الرسائل النصية غير مهيأة في إعدادات Supabase. لم يتم إنشاء جلسة دخول."
          : message,
      );
    } finally {
      setBusy(false);
    }
  }

  async function linkLegacyAccount() {
    if (busy) return;
    const normalized = normalizePhone(toEnglishDigits(phone));
    if (!isValidPhone(normalized)) {
      Alert.alert("رقم الهاتف غير صحيح", "أدخل رقم الهاتف المرتبط بحسابك السابق.");
      return;
    }
    if (legacyPassword.length < 6) {
      Alert.alert("كلمة المرور مطلوبة", "أدخل كلمة مرور حسابك السابق لمرة واحدة حتى نربطه برمز التحقق.");
      return;
    }
    setBusy(true);
    try {
      const result = await authProxy<{ session: { access_token: string; refresh_token: string } | null }>("/login", {
        phone: normalized,
        password: legacyPassword,
      });
      if (!result.session) throw new Error("تعذّر التحقق من الحساب السابق.");
      const { error: sessionError } = await supabase.auth.setSession(result.session);
      if (sessionError) throw sessionError;

      // Link the verified phone identity to the existing user. Supabase sends
      // a phone_change OTP; verifying it preserves the existing user ID/data.
      const { error: phoneError } = await supabase.auth.updateUser({ phone: normalized });
      if (phoneError) throw phoneError;
      setPhone(normalized);
      setLegacyPassword("");
      setPendingPhoneChange(true);
      setOtp("");
      setStep("otp");
      Alert.alert("تأكيد ربط الحساب", "أرسلنا رمزاً إلى هاتفك. أدخله حتى يبقى حسابك السابق وبياناتك كما هي.");
    } catch (error) {
      Alert.alert("تعذّر ربط الحساب", error instanceof Error ? error.message : "راجع رقم الهاتف وكلمة المرور وحاول مرة ثانية.");
    } finally {
      setBusy(false);
    }
  }

  async function resendOtp() {
    if (!pendingPhoneChange) {
      await sendOtp();
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ phone: normalizePhone(phone) });
      if (error) throw error;
      Alert.alert("تم إرسال الرمز", "أعدنا إرسال رمز ربط الحساب إلى هاتفك.");
    } catch (error) {
      Alert.alert("تعذّر إعادة الإرسال", error instanceof Error ? error.message : "حاول مرة ثانية.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    if (busy) return;
    const normalized = normalizePhone(toEnglishDigits(phone));
    const code = toEnglishDigits(otp).replace(/\D/g, "");
    if (!isValidPhone(normalized)) {
      setStep("details");
      Alert.alert("رقم الهاتف غير صحيح", "أعد إدخال رقم هاتف صحيح.");
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      Alert.alert("رمز غير مكتمل", "أدخل رمز التحقق المكوّن من 6 أرقام.");
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        phone: normalized,
        token: code,
        type: pendingPhoneChange ? "phone_change" : "sms",
      });
      if (error) throw error;
      const userId = data.user?.id ?? data.session?.user.id;
      if (!userId || !data.session) {
        throw new Error("تم التحقق لكن تعذّر إنشاء جلسة الحساب. حاول مرة ثانية.");
      }

      setPendingPhoneChange(false);
      const [roleResult, profileResult] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", userId),
        supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
        refresh(),
      ]);
      if (roleResult.error) throw roleResult.error;
      if (profileResult.error) throw profileResult.error;

      const roles = (roleResult.data ?? []).map((row) => row.role);
      if (roles.includes("super_admin")) {
        router.replace("/admin/bootstrap");
      } else if (roles.includes("admin")) {
        router.replace("/admin");
      } else if (!String(profileResult.data?.full_name ?? "").trim()) {
        router.replace("/profile");
      } else {
        router.replace("/");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "رمز التحقق غير صحيح أو منتهي الصلاحية.";
      Alert.alert("فشل التحقق", message);
    } finally {
      setBusy(false);
    }
  }

  async function signInAdmin() {
    if (adminBusy) return;
    const emailValue = adminEmail.trim().toLowerCase();
    if (!emailValue || !adminPassword) {
      Alert.alert("بيانات ناقصة", "أدخل بريد الإدارة وكلمة المرور.");
      return;
    }
    setAdminBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailValue,
        password: adminPassword,
      });
      if (error) throw error;
      const userId = data.user?.id;
      if (!userId) throw new Error("تعذّر تحديد حساب الإدارة.");
      const { data: roleRows, error: roleError } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (roleError) throw roleError;
      const roles = (roleRows ?? []).map((row) => row.role);
      if (!roles.includes("admin") && !roles.includes("super_admin")) {
        await supabase.auth.signOut();
        throw new Error("هذا الحساب لا يملك صلاحية الإدارة.");
      }
      await refresh();
      setAdminVisible(false);
      setAdminPassword("");
      router.replace(roles.includes("super_admin") ? "/admin/bootstrap" : "/admin");
    } catch (error) {
      Alert.alert("تعذّر دخول الإدارة", error instanceof Error ? error.message : "بيانات الدخول غير صحيحة.");
    } finally {
      setAdminBusy(false);
    }
  }

  const isSignup = mode === "signup";
  const brandMark = logoUrl
    ? <Image source={{ uri: logoUrl }} style={styles.companyLogo} resizeMode="contain" />
    : <LinearGradient colors={[palette.brand, palette.brandGlow]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.brandMark}><Text style={styles.brandLetter}>م</Text></LinearGradient>;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.brandTop}>
            {welcomeVisualUrl ? <ExpoImage source={{ uri: welcomeVisualUrl }} style={styles.companyWelcomeVisual} contentFit="contain" autoplay={welcomeVisualAnimated} /> : null}
            <Pressable onPress={handleLogoTap} accessibilityRole="image" accessibilityLabel="شعار ممنون">
              {brandMark}
            </Pressable>
            <Text style={styles.brandName}>{companyName}</Text>
            <Text style={styles.brandCaption}>{welcomeMessage}</Text>
          </View>

          {step === "details" ? (
            <>
              <View style={styles.modeSwitch}>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: isSignup }} onPress={() => changeMode("signup")} style={[styles.modeOption, isSignup && styles.modeOptionActive]}>
                  <Text style={[styles.modeText, isSignup && styles.modeTextActive]}>حساب جديد</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: !isSignup }} onPress={() => changeMode("login")} style={[styles.modeOption, !isSignup && styles.modeOptionActive]}>
                  <Text style={[styles.modeText, !isSignup && styles.modeTextActive]}>تسجيل دخول</Text>
                </Pressable>
              </View>

              <View style={styles.form}>
                <Text style={styles.heading}>{isSignup ? "إنشاء حساب جديد" : "تسجيل الدخول برقم الهاتف"}</Text>
                <Text style={styles.description}>أدخل رقم هاتفك وسنرسل لك رمز تحقق برسالة نصية.</Text>
                {isSignup ? (
                  <>
                    <AuthField title="الاسم الكامل" icon="user">
                      <RealInput value={name} onChangeText={setName} placeholder="مثال: أحمد محمد" autoCapitalize="words" textContentType="name" maxLength={100} style={styles.inputRtl} />
                    </AuthField>
                    <AuthField title="البريد الإلكتروني" hint="اختياري" icon="mail">
                      <RealInput value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" textContentType="emailAddress" maxLength={255} style={styles.inputLtr} />
                    </AuthField>
                  </>
                ) : null}
                <AuthField title="رقم الهاتف" icon="phone">
                  <RealInput value={phone} onChangeText={(value) => setPhone(toEnglishDigits(value))} placeholder="07XXXXXXXXX" keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" maxLength={30} style={styles.inputLtr} />
                </AuthField>
                <Text style={styles.hint}>سيُحوّل الرقم تلقائياً إلى الصيغة الدولية ‎+964 عند الإرسال.</Text>
                <Button title={busy ? "جارٍ إرسال الرمز..." : "إرسال رمز التحقق"} onPress={sendOtp} loading={busy} style={styles.submit} />
                {!isSignup ? (
                  <Pressable onPress={() => setLegacyLinkVisible((visible) => !visible)} style={styles.resend}>
                    <Text style={styles.textActionLabel}>عندي حساب سابق وأريد ربطه برمز التحقق</Text>
                  </Pressable>
                ) : null}
                {!isSignup && legacyLinkVisible ? (
                  <View style={styles.legacyLinkPanel}>
                    <Text style={styles.hint}>هذا الربط لمرة واحدة للحسابات القديمة، ويحافظ على بيانات الحساب ورقمه التعريفي.</Text>
                    <AuthField title="كلمة مرور الحساب السابق" icon="lock">
                      <RealInput value={legacyPassword} onChangeText={setLegacyPassword} placeholder="كلمة المرور الحالية" secureTextEntry autoCapitalize="none" maxLength={128} style={styles.inputLtr} />
                    </AuthField>
                    <Button title={busy ? "جارٍ ربط الحساب..." : "تحقق وأرسل رمز الربط"} onPress={linkLegacyAccount} loading={busy} style={styles.submit} />
                  </View>
                ) : null}
              </View>
            </>
          ) : (
            <View style={styles.form}>
              <Text style={styles.heading}>تأكيد رقم الهاتف</Text>
              <Text style={styles.description}>أدخل رمز التحقق المكوّن من 6 أرقام الذي وصلك برسالة نصية.</Text>
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>رقم الهاتف</Text>
                <Text style={styles.phoneValue}>{phone}</Text>
              </View>
              <AuthField title="رمز التحقق" icon="lock">
                <RealInput value={otp} onChangeText={(value) => setOtp(toEnglishDigits(value).replace(/\D/g, "").slice(0, 6))} placeholder="------" keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={6} style={styles.otpInput} />
              </AuthField>
              <Button title={busy ? "جارٍ التحقق..." : "تأكيد الرمز والدخول"} onPress={verifyOtp} loading={busy} style={styles.submit} />
              <Pressable onPress={resendOtp} disabled={busy} style={styles.resend}>
                <Text style={styles.textActionLabel}>إعادة إرسال الرمز</Text>
              </Pressable>
              <Pressable onPress={() => { setStep("details"); setOtp(""); setPendingPhoneChange(false); }} disabled={busy} style={styles.resend}>
                <Text style={styles.textActionLabel}>تغيير رقم الهاتف</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={adminVisible} transparent animationType="fade" onRequestClose={() => setAdminVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.adminCard}>
            <Text style={styles.adminTitle}>دخول الإدارة</Text>
            <Text style={styles.adminDescription}>هذه الواجهة مخصصة لحسابات الإدارة المصرّح بها فقط.</Text>
            <RealInput value={adminEmail} onChangeText={setAdminEmail} placeholder="البريد الإلكتروني" keyboardType="email-address" autoCapitalize="none" autoComplete="email" style={styles.inputLtr} />
            <RealInput value={adminPassword} onChangeText={setAdminPassword} placeholder="كلمة المرور" secureTextEntry autoCapitalize="none" style={{ ...styles.inputLtr, marginTop: 12 }} />
            <Button title="دخول لوحة الإدارة" onPress={signInAdmin} loading={adminBusy} style={styles.submit} />
            <Pressable onPress={() => { setAdminVisible(false); setAdminPassword(""); }} style={styles.cancelAdmin}>
              <Text style={styles.textActionLabel}>إلغاء</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function AuthField({ title, hint, icon, children }: { title: string; hint?: string; icon: AuthIconName; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={styles.fieldLabel}>{title}</Text>
        {!!hint && <Text style={styles.fieldHint}>({hint})</Text>}
      </View>
      <View style={styles.inputWrap}>
        {children}
        <AuthFieldIcon name={icon} />
      </View>
    </View>
  );
}

function AuthFieldIcon({ name }: { name: AuthIconName }) {
  const common = { stroke: palette.muted, strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" as const };
  return (
    <View pointerEvents="none" style={styles.inputIcon}>
      <Svg width={20} height={20} viewBox="0 0 24 24">
        {name === "user" ? <><Circle {...common} cx="12" cy="8" r="4" /><Path {...common} d="M4.5 21a7.5 7.5 0 0 1 15 0" /></>
          : name === "phone" ? <Path {...common} d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.7a2 2 0 0 1-.6 1.9L7.2 10a16 16 0 0 0 6.8 6.8l1.7-1.8a2 2 0 0 1 1.9-.6l2.7.5a2 2 0 0 1 1.7 2Z" />
          : name === "mail" ? <><Rect {...common} x="3" y="5" width="18" height="14" rx="2" /><Path {...common} d="m3 7 9 6 9-6" /></>
          : <><Rect {...common} x="4" y="10" width="16" height="11" rx="2" /><Path {...common} d="M8 10V7a4 4 0 0 1 8 0v3" /></>}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.pageCanvas },
  flex: { flex: 1 },
  content: { flexGrow: 1, width: "100%", maxWidth: 480, alignSelf: "center", paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: space.xxl },
  brandTop: { alignItems: "center", paddingBottom: 24 },
  companyWelcomeVisual: { width: "100%", maxWidth: 320, height: 140, marginBottom: 12 },
  companyLogo: { width: 88, height: 88, borderRadius: 24, backgroundColor: "#FFFFFF", marginBottom: 6 },
  brandMark: { width: 80, height: 80, borderRadius: 24, alignItems: "center", justifyContent: "center", shadowColor: palette.brand, shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 5 },
  brandLetter: { color: palette.white, fontSize: 34, fontWeight: "900" },
  brandName: { color: palette.ink, fontSize: 36, fontWeight: "900", marginTop: 12, letterSpacing: -0.5, width: "100%", maxWidth: 320, textAlign: "center", lineHeight: 44, flexShrink: 1 },
  brandCaption: { color: palette.muted, fontSize: 13, fontWeight: "600", marginTop: 7, width: "100%", maxWidth: 320, textAlign: "center", lineHeight: 24, flexShrink: 1 },
  modeSwitch: { flexDirection: "row", backgroundColor: palette.surfaceSoft, borderRadius: 12, padding: 6, marginBottom: 24, borderWidth: 1, borderColor: palette.line },
  modeOption: { flex: 1, minHeight: 48, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  modeOptionActive: { backgroundColor: palette.brand, elevation: 2 },
  modeText: { color: palette.muted, fontSize: 14, fontWeight: "800" },
  modeTextActive: { color: palette.white },
  form: { flex: 1 },
  heading: { color: palette.ink, fontSize: 20, fontWeight: "900", textAlign: "center", marginBottom: 8 },
  description: { color: palette.muted, fontSize: 13, fontWeight: "600", lineHeight: 23, textAlign: "center", marginBottom: 24 },
  field: { marginBottom: 20 },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10 },
  fieldLabel: { color: palette.ink, fontSize: 14, fontWeight: "800" },
  fieldHint: { color: palette.muted, fontSize: 12 },
  inputWrap: { position: "relative", justifyContent: "center" },
  inputIcon: { position: "absolute", left: 14, top: 0, bottom: 0, justifyContent: "center" },
  inputRtl: { minHeight: 64, borderRadius: 12, paddingLeft: 46, paddingRight: 16, textAlign: "right", fontSize: 16, borderColor: palette.line, backgroundColor: palette.surfaceSoft },
  inputLtr: { minHeight: 64, borderRadius: 12, paddingLeft: 46, paddingRight: 16, textAlign: "left", fontSize: 16, borderColor: palette.line, backgroundColor: palette.surfaceSoft },
  otpInput: { minHeight: 64, borderRadius: 12, paddingHorizontal: 16, textAlign: "center", fontSize: 22, letterSpacing: 10, fontWeight: "900", borderColor: palette.line, backgroundColor: palette.surfaceSoft },
  phoneValue: { color: palette.ink, fontSize: 17, fontWeight: "800", textAlign: "center", paddingVertical: 14, backgroundColor: palette.surfaceSoft, borderRadius: 12 },
  hint: { color: palette.muted, fontSize: 11, fontWeight: "600", marginTop: 6, lineHeight: 18 },
  submit: { width: "100%", minHeight: 56, borderRadius: 12, marginTop: 8 },
  resend: { alignSelf: "center", padding: 12 },
  legacyLinkPanel: { marginTop: 10, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surfaceSoft },
  textActionLabel: { color: palette.brand, fontSize: 13, fontWeight: "800" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", padding: 24 },
  adminCard: { width: "100%", maxWidth: 420, alignSelf: "center", backgroundColor: palette.surface, borderRadius: 18, padding: 22, borderWidth: 1, borderColor: palette.line },
  adminTitle: { color: palette.ink, fontSize: 20, fontWeight: "900", textAlign: "center", marginBottom: 8 },
  adminDescription: { color: palette.muted, fontSize: 12, lineHeight: 20, textAlign: "center", marginBottom: 18 },
  cancelAdmin: { alignSelf: "center", padding: 12 },
});
