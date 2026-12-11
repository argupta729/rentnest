const { randomUUID } = require('node:crypto');
const { test, expect, devices } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');

const run = randomUUID();
const password = randomUUID();
const owner = 'browser-owner.' + run + '@rentnest.example';
const tenant = 'browser-tenant.' + run + '@rentnest.example';
const title = 'Terrace ' + run;
const createdAccounts = new Set([owner, tenant]);

async function checkAccessibility(page) {
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
}

async function signUp(page, email, role) {
    await page.goto('/register');
    await page.getByLabel('Full name').fill(role + ' browser test');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('radio', { name: new RegExp('^' + role, 'i') }).check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('status')).toHaveText('Account created. Log in to continue.');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Log in' }).click();
}

test.afterAll(async () => {
    const pool = require('../config/db');
    try {
        await pool.query('DELETE p FROM properties p JOIN users u ON p.owner_id = u.id WHERE u.email IN (?)', [[...createdAccounts]]);
        await pool.query('DELETE FROM users WHERE email IN (?)', [[...createdAccounts]]);
    } finally {
        await pool.end();
    }
});

test('owner lists a home, tenant filters and saves it, and the owner answers the tenant inquiry', async ({ page, browser, baseURL }) => {
    await signUp(page, owner, 'owner');
    await expect(page.getByRole('heading', { name: 'My listings' })).toBeVisible();
    expect((await page.context().cookies()).find(cookie => cookie.name === 'rentnest_session')?.httpOnly).toBe(true);

    await page.getByRole('link', { name: 'New listing' }).click();
    await page.getByLabel('Listing title').fill(title);
    await page.getByLabel('City', { exact: true }).fill('Bengaluru');
    await page.getByLabel('Neighbourhood').fill('Indiranagar');
    await page.getByLabel('Description').fill('A sunny two-bedroom rental for the browser test.');
    await page.getByLabel('Monthly rent').fill('33000');
    await page.getByLabel('Bedrooms').fill('2');
    await page.getByLabel('Area').fill('950');
    await page.getByLabel('Furnishing').selectOption('Furnished');
    await page.getByRole('checkbox', { name: 'Balcony' }).check();
    await page.getByRole('button', { name: 'Create listing' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();

    await page.getByRole('link', { name: 'Edit ' + title }).click();
    await page.getByLabel('Monthly rent').fill('34500');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(/34,500/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'My listings' })).toBeVisible();

    const tenantContext = await browser.newContext({ baseURL });
    try {
        const tenantPage = await tenantContext.newPage();
        await signUp(tenantPage, tenant, 'tenant');
        await expect(tenantPage.getByRole('heading', { name: 'Saved homes' })).toBeVisible();
        await tenantPage.goto('/');
        await tenantPage.getByLabel('Where are you looking?').fill(run);
        await tenantPage.getByRole('button', { name: 'Search homes' }).click();
        await expect(tenantPage.getByText('1 home available')).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Rent, bedrooms & furnishing' }).click();
        await tenantPage.getByLabel('Minimum rent').fill('35000');
        await tenantPage.getByLabel('Maximum rent').fill('30000');
        await tenantPage.getByRole('button', { name: 'Apply filters' }).click();
        await expect(tenantPage.getByRole('alert')).toHaveText(/Maximum rent must be/);
        await tenantPage.getByLabel('Minimum rent').fill('30000');
        await tenantPage.getByLabel('Maximum rent').fill('35000');
        await tenantPage.getByLabel('Bedrooms').selectOption('2');
        await tenantPage.getByLabel('Furnishing').selectOption('Furnished');
        await tenantPage.getByLabel('Sort by').selectOption('price_asc');
        await tenantPage.getByRole('button', { name: 'Apply filters' }).click();
        await expect(tenantPage).toHaveURL(/sort=price_asc/);
        await expect(tenantPage.getByText('1 home available')).toBeVisible();
        await tenantPage.getByRole('link', { name: title }).click();
        await expect(tenantPage.getByRole('heading', { name: title })).toBeVisible();
        await expect(tenantPage.getByRole('listitem').filter({ hasText: 'Balcony' })).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Save home' }).click();
        await expect(tenantPage.getByRole('button', { name: 'Save home' })).toHaveAttribute('aria-pressed', 'true');
        const inquiry = 'Could we arrange a viewing for next Wednesday?';
        const response = 'Wednesday afternoon is available for a viewing.';
        await tenantPage.getByLabel('Your message').fill(inquiry);
        await tenantPage.getByRole('button', { name: 'Send inquiry' }).click();
        await expect(tenantPage.getByText('Inquiry sent to the owner.')).toBeVisible();
        await tenantPage.getByRole('link', { name: 'View inquiry history' }).click();
        await expect(tenantPage.getByText('Awaiting reply', { exact: true })).toBeVisible();
        await page.reload();
        await expect(page.getByText('Inquiries awaiting reply').locator('..').locator('dd')).toHaveText('1');
        await page.getByRole('link', { name: 'Inquiry inbox' }).click();
        await expect(page.getByText(inquiry)).toBeVisible();
        await page.getByLabel('Your reply').fill(response);
        await page.getByRole('button', { name: 'Send reply' }).click();
        await expect(page.getByText(response)).toBeVisible();
        await checkAccessibility(page);
        await tenantPage.reload();
        await expect(tenantPage.getByText(response)).toBeVisible();
        await expect(tenantPage.getByText('Replied', { exact: true })).toBeVisible();
        let allowSavedResponse;
        const savedResponse = new Promise(resolve => { allowSavedResponse = resolve; });
        await tenantPage.route('**/api/properties/saved-status?*', async route => {
            await savedResponse;
            await route.continue();
        });
        try {
            await tenantPage.goto('/properties?q=' + run);
            await expect(tenantPage.getByRole('link', { name: title })).toBeVisible();
            await expect(tenantPage.getByRole('button', { name: 'Save ' + title, exact: true })).toHaveCount(0);
        } finally {
            allowSavedResponse();
        }
        await expect(tenantPage.getByRole('button', { name: 'Save ' + title })).toHaveAttribute('aria-pressed', 'true');
        await tenantPage.unroute('**/api/properties/saved-status?*');
        await tenantPage.getByRole('link', { name: 'Saved homes' }).click();
        await expect(tenantPage.getByRole('link', { name: title })).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Remove ' + title + ' from saved homes' }).click();
        await expect(tenantPage.getByText('You haven’t saved any homes yet.')).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Log out' }).click();
        await tenantPage.goto('/dashboard');
        await expect(tenantPage.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
    } finally {
        await tenantContext.close();
    }
    await page.goto('/dashboard');
    await expect(page.getByText('Inquiries awaiting reply').locator('..').locator('dd')).toHaveText('0');
    await page.getByRole('button', { name: 'Unpublish' }).click();
    await expect(page.getByText('Unpublished', { exact: true })).toBeVisible();
    await page.goto('/properties?q=' + run);
    await expect(page.getByText('No homes match these filters.')).toBeVisible();
});

test('mobile navigation and form controls support keyboard use and pass axe', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    try {
        const page = await context.newPage();
        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Find a place to feel at home.' })).toBeVisible();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
        await page.getByRole('button', { name: 'Menu' }).click();
        const navigation = page.getByRole('navigation', { name: 'Main navigation' });
        await navigation.getByRole('link', { name: 'Find a home' }).click();
        await expect(page.getByRole('heading', { name: 'Explore homes.' })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth)).toBe(true);
        await page.getByLabel('Search', { exact: true }).fill('No home matches this unique search');
        await page.getByRole('button', { name: 'Apply filters' }).click();
        await expect(page.getByText('No homes match these filters.')).toBeVisible();
        await checkAccessibility(page);
    } finally {
        await context.close();
    }
});

test('catalogue distinguishes a request failure from an empty search and retries', async ({ page }) => {
    await page.route('**/api/properties?*', route => route.fulfill({
        status: 503,
        json: { message: 'Catalogue is temporarily unavailable.' },
    }));
    await page.goto('/properties?q=' + run);
    await expect(page.getByRole('alert')).toHaveText(/Catalogue is temporarily unavailable/);
    await expect(page.getByText('No homes match these filters.')).toHaveCount(0);
    await page.unroute('**/api/properties?*');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('No homes match these filters.')).toBeVisible();
});

for (const [device, options] of Object.entries({
    desktop: { viewport: { width: 1440, height: 900 } },
    mobile: devices['Pixel 7'],
})) {
    test('review all public and authenticated pages on ' + device, async ({ browser, baseURL }, testInfo) => {
        test.setTimeout(70000);
        const context = await browser.newContext({ baseURL, ...options });
        const page = await context.newPage();
        const routeOwner = 'review-owner-' + device + '.' + run + '@rentnest.example';
        const routeTenant = 'review-tenant-' + device + '.' + run + '@rentnest.example';
        const fixtureTitle = 'Review Home ' + device + ' ' + run;
        const originHeader = { Origin: baseURL };

        async function register(email, role) {
            const response = await context.request.post('/api/auth/register', {
                headers: originHeader, data: { name: role + ' review', email, password, role },
            });
            expect(response.status()).toBe(201);
            createdAccounts.add(email);
        }
        async function login(email) {
            const response = await context.request.post('/api/auth/login', {
                headers: originHeader, data: { email, password },
            });
            expect(response.status()).toBe(200);
            return { ...originHeader, 'X-CSRF-Token': (await response.json()).csrfToken };
        }
        async function logout(headers) {
            expect((await context.request.post('/api/auth/logout', { headers })).status()).toBe(204);
        }
        async function review(name, path, heading) {
            await test.step(name, async () => {
                await page.goto(path);
                await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
                expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
                await checkAccessibility(page);
                if (process.env.RENTNEST_CAPTURE === '1') {
                    await page.screenshot({ path: testInfo.outputPath(name + '.png'), fullPage: true });
                }
            });
        }

        try {
            await register(routeOwner, 'owner');
            let headers = await login(routeOwner);
            const created = await context.request.post('/api/properties', {
                headers,
                data: {
                    title: fixtureTitle, description: 'A synthetic home for the browser audit.',
                    rent: 27000, city: 'Pune', location: 'Koregaon Park', property_type: 'Studio',
                    bedrooms: 0, area_sqft: 720, image: '/homes/studio.jpg',
                },
            });
            expect(created.status()).toBe(201);
            const { id } = await created.json();
            await logout(headers);

            await review('home', '/', 'Find a place to feel at home.');
            await review('catalogue', '/properties?q=' + run, 'Explore homes.');
            await expect(page.getByRole('link', { name: fixtureTitle })).toBeVisible();
            await review('listing-detail', '/properties/' + id, fixtureTitle);
            await expect(page.getByRole('link', { name: 'Log in to save' })).toBeVisible();
            await review('missing-listing', '/properties/invalid-id', 'Listing unavailable');
            await review('catalogue-out-of-range', '/properties?q=' + run + '&page=100', 'Explore homes.');
            await page.getByRole('button', { name: 'Back to first page' }).click();
            await expect(page.getByRole('link', { name: fixtureTitle })).toBeVisible();
            await review('login', '/login', 'Welcome back.');
            await review('registration', '/register', 'Create an account');
            await review('not-found', '/unknown-page', 'Page not found');
            await review('anonymous-owner-redirect', '/dashboard/listings/new', 'Welcome back.');

            headers = await login(routeOwner);
            await review('owner-dashboard', '/dashboard', 'My listings');
            await expect(page.getByRole('heading', { name: fixtureTitle })).toBeVisible();
            await review('owner-inbox', '/dashboard/inquiries', 'Inquiry inbox');
            await expect(page.getByText('Inquiries from tenants will appear here.')).toBeVisible();
            await review('new-listing', '/dashboard/listings/new', 'New listing');
            await expect(page.getByLabel('Monthly rent')).toBeVisible();
            await review('edit-listing', '/dashboard/listings/' + id + '/edit', 'Edit listing');
            await expect(page.getByLabel('Listing title')).toHaveValue(fixtureTitle);
            await logout(headers);

            await register(routeTenant, 'tenant');
            headers = await login(routeTenant);
            await review('empty-saved-homes', '/dashboard', 'Saved homes');
            await expect(page.getByText('You haven’t saved any homes yet.')).toBeVisible();
            await review('empty-inquiry-history', '/dashboard/inquiries', 'Inquiry history');
            await expect(page.getByText('You haven’t sent any inquiries yet.')).toBeVisible();
            expect((await context.request.put('/api/properties/saved/' + id, { headers })).status()).toBe(204);
            await review('saved-homes', '/dashboard', 'Saved homes');
            await expect(page.getByRole('link', { name: fixtureTitle })).toBeVisible();
            await review('tenant-owner-redirect', '/dashboard/listings/new', 'Saved homes');
            await review('inquiry-form', '/properties/' + id, fixtureTitle);
            await expect(page.getByLabel('Your message')).toBeVisible();
            expect((await context.request.post('/api/inquiries/property/' + id, {
                headers, data: { message: 'When can we visit this lovely home?' },
            })).status()).toBe(201);
            await review('inquiry-history', '/dashboard/inquiries', 'Inquiry history');
            await expect(page.getByText('When can we visit this lovely home?')).toBeVisible();
            await logout(headers);
            await login(routeOwner);
            await review('owner-reply-form', '/dashboard/inquiries', 'Inquiry inbox');
            await expect(page.getByLabel('Your reply')).toBeVisible();
        } finally {
            await context.close();
        }
    });
}
