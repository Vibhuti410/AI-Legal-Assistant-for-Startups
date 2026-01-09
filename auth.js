// Authentication JavaScript
const SUPABASE_URL = window.SUPABASE_URL;
const SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY;
const { createClient } = supabase;
const supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let isSignUp = false;

// DOM elements
const authForm = document.getElementById('auth-form');
const authTitle = document.getElementById('auth-title');
const authSubtitle = document.getElementById('auth-subtitle');
const submitButton = document.getElementById('submit-button');
const toggleMode = document.getElementById('toggle-mode');
const errorMessage = document.getElementById('error-message');
const successMessage = document.getElementById('success-message');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');

// --- Helpers ---

// Show error message
function showError(message) {
    if (errorMessage) {
        errorMessage.textContent = message;
        errorMessage.style.display = 'block';
    }
    if (successMessage) successMessage.style.display = 'none';
}

// Show success message
function showSuccess(message) {
    if (successMessage) {
        successMessage.textContent = message;
        successMessage.style.display = 'block';
    }
    if (errorMessage) errorMessage.style.display = 'none';
}

// Hide messages
function hideMessages() {
    if (errorMessage) errorMessage.style.display = 'none';
    if (successMessage) successMessage.style.display = 'none';
}

// Set loading state
function setLoading(loading) {
    if (!submitButton) return;
    if (loading) {
        submitButton.classList.add('loading');
        submitButton.disabled = true;
        submitButton.textContent = 'Loading...';
    } else {
        submitButton.classList.remove('loading');
        submitButton.disabled = false;
        submitButton.textContent = isSignUp ? 'Sign Up' : 'Sign In';
    }
}

/**
 * Upsert user profile into `user_profiles` table.
 * Uses the supabaseClient which will include the user's JWT (if signed in).
 * profile: { display_name, age, company, avatar_url? }
 */
async function upsertProfile(userId, profile) {
    if (!userId) return { data: null, error: 'No userId provided' };

    try {
        const payload = {
            user_id: userId,
            display_name: profile.display_name || null,
            age: profile.age || null,
            company: profile.company || null,
            avatar_url: profile.avatar_url || null
        };

        const { data, error } = await supabaseClient
            .from('user_profiles')
            .upsert(payload, { onConflict: ['user_id'] });

        if (error) {
            console.error('Profile upsert error', error);
            return { data: null, error };
        }
        return { data, error: null };
    } catch (err) {
        console.error('Profile upsert caught error', err);
        return { data: null, error: err };
    }
}

/**
 * If we previously stored a pending_profile (when signup needs email confirmation),
 * apply it after the user successfully signs in.
 */
async function applyPendingProfileIfAny(userId) {
    try {
        const raw = localStorage.getItem('pending_profile');
        if (!raw) return;
        const pending = JSON.parse(raw);
        if (!pending) return;

        // Upsert the pending profile
        await upsertProfile(userId, pending);

        // Remove pending profile after applying
        localStorage.removeItem('pending_profile');
    } catch (err) {
        console.warn('applyPendingProfileIfAny error', err);
    }
}

// Check if user is already logged in
async function checkExistingSession() {
    // Prefer using SDK's getUser/getSession
    try {
        const { data: sessionData } = await supabaseClient.auth.getSession();
        const session = sessionData?.session;
        if (session && session.access_token) {
            // Save token in localStorage for backwards compatibility with other code
            localStorage.setItem('supabase_access_token', session.access_token);

            // Optionally apply pending profile (if any)
            const { data: userData } = await supabaseClient.auth.getUser();
            const user = userData?.user;
            if (user && user.id) {
                await applyPendingProfileIfAny(user.id);
                // Redirect to chatbot
                window.location.href = 'chatbot.html';
                return true;
            }
        }
    } catch (sdkErr) {
        // If SDK call fails for some reason, fall back to REST token check
        console.warn('supabaseClient.auth.getSession() failed. Falling back to REST check.', sdkErr);
    }

    // Fallback: if still have a raw token in localStorage, validate it with REST call
    const token = localStorage.getItem('supabase_access_token');
    if (!token) return false;

    try {
        const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            method: 'GET',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${token}`
            }
        });

        if (response.ok) {
            const user = await response.json();
            if (user && user.id) {
                // Ensure SDK session is in sync: optionally set session via SDK - supabase-js doesn't allow setting session client-side directly.
                // Redirect to chatbot
                window.location.href = 'chatbot.html';
                return true;
            }
        }
    } catch (error) {
        console.error('Session check (fallback) error:', error);
    }

    // Clear invalid token
    localStorage.removeItem('supabase_access_token');
    return false;
}

// Toggle between sign in and sign up
function toggleAuthMode() {
    isSignUp = !isSignUp;

    // Get signup-only fields
    const signupFields = document.querySelectorAll('.signup-only');

    if (isSignUp) {
        authTitle.textContent = 'Sign Up';
        authSubtitle.textContent = 'Create your AI Legal Assistant account';
        submitButton.textContent = 'Sign Up';
        toggleMode.textContent = 'Already have an account? Sign in';

        // Show signup-only fields
        signupFields.forEach(field => {
            field.style.display = 'block';
        });

        // Make name and age required for signup
        const nameEl = document.getElementById('signup-name');
        const ageEl = document.getElementById('signup-age');
        if (nameEl) nameEl.required = true;
        if (ageEl) ageEl.required = true;
    } else {
        authTitle.textContent = 'Sign In';
        authSubtitle.textContent = 'Access your AI Legal Assistant';
        submitButton.textContent = 'Sign In';
        toggleMode.textContent = 'Don\'t have an account? Sign up';

        // Hide signup-only fields
        signupFields.forEach(field => {
            field.style.display = 'none';
        });

        // Remove required attribute for signin
        const nameEl = document.getElementById('signup-name');
        const ageEl = document.getElementById('signup-age');
        if (nameEl) nameEl.required = false;
        if (ageEl) ageEl.required = false;
    }

    hideMessages();
}

// Handle form submission
async function handleAuth(event) {
    event.preventDefault();

    const email = emailInput.value.trim();
    const password = passwordInput.value.trim();

    if (!email || !password) {
        showError('Please enter both email and password');
        return;
    }

    setLoading(true);
    hideMessages();

    try {
        let result;

        if (isSignUp) {
            // Get additional signup fields
            const fullNameEl = document.getElementById('signup-name');
            const ageEl = document.getElementById('signup-age');
            const companyEl = document.getElementById('signup-company');

            const fullName = fullNameEl ? fullNameEl.value.trim() : '';
            const ageStr = ageEl ? ageEl.value.trim() : '';
            const company = companyEl ? companyEl.value.trim() : '';

            // Validate required fields
            if (!fullName) {
                showError('Please enter your full name');
                setLoading(false);
                return;
            }

            if (!ageStr) {
                showError('Please enter your age');
                setLoading(false);
                return;
            }

            const age = parseInt(ageStr, 10);
            if (Number.isNaN(age) || age < 0) {
                showError('Please enter a valid age');
                setLoading(false);
                return;
            }

            // Sign up with additional user metadata
            result = await supabaseClient.auth.signUp({
                email: email,
                password: password,
                options: {
                    data: {
                        full_name: fullName,
                        age: age,
                        company: company || null
                    }
                }
            });

            // If no session (email confirm required), store pending profile locally
            if (result && !result.error && (!result.data || !result.data.session)) {
                // Save pending profile so we can upsert after first successful login
                const pending = {
                    display_name: fullName,
                    age: age,
                    company: company || null
                };
                localStorage.setItem('pending_profile', JSON.stringify(pending));
            }

        } else {
            // Sign in
            result = await supabaseClient.auth.signInWithPassword({
                email: email,
                password: password
            });
        }

        // Handle errors from Supabase
        if (result && result.error) {
            showError(result.error.message || 'Authentication error');
            setLoading(false);
            return;
        }

        // Post-auth behaviour
        if (isSignUp) {
            // For sign up flows
            const user = result?.data?.user || null;
            const session = result?.data?.session || null;

            if (session && session.access_token && user) {
                // Store token for other code that expects it
                localStorage.setItem('supabase_access_token', session.access_token);

                // Upsert profile immediately (session present)
                try {
                    await upsertProfile(user.id, {
                        display_name: (document.getElementById('signup-name')?.value || '').trim(),
                        age: parseInt(document.getElementById('signup-age')?.value || '', 10) || null,
                        company: document.getElementById('signup-company')?.value || null
                    });
                } catch (e) {
                    console.warn('Error upserting profile after signup', e);
                }

                showSuccess('Account created successfully! Redirecting...');
                setTimeout(() => {
                    window.location.href = 'chatbot.html';
                }, 1200);
            } else {
                // Email confirmation required or no session returned
                showSuccess('Account created! Please check your email to confirm your account, then sign in.');
                setLoading(false);
            }
        } else {
            // Sign in flow
            const session = result?.data?.session || null;
            const user = result?.data?.user || null;

            if (session && session.access_token) {
                // Store token
                localStorage.setItem('supabase_access_token', session.access_token);

                // If sign in succeeded, apply pending profile if present
                if (user && user.id) {
                    try {
                        await applyPendingProfileIfAny(user.id);
                    } catch (e) {
                        console.warn('applyPendingProfileIfAny failed', e);
                    }
                }

                showSuccess('Signed in successfully! Redirecting...');
                setTimeout(() => {
                    window.location.href = 'chatbot.html';
                }, 900);
            } else {
                showError('Sign in failed. Please try again.');
                setLoading(false);
            }
        }

    } catch (error) {
        console.error('Auth error:', error);
        showError('An error occurred. Please try again.');
        setLoading(false);
    }
}

// Event listeners
document.addEventListener('DOMContentLoaded', function() {
    // Check if user is already logged in
    checkExistingSession();

    // Form submission
    if (authForm) authForm.addEventListener('submit', handleAuth);

    // Toggle mode
    if (toggleMode) toggleMode.addEventListener('click', toggleAuthMode);

    // Clear messages when typing
    if (emailInput) emailInput.addEventListener('input', hideMessages);
    if (passwordInput) passwordInput.addEventListener('input', hideMessages);
});
