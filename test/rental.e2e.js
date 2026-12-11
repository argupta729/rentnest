const { randomUUID } = require('node:crypto');
const { test, expect, devices } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');

const run = randomUUID();
const password = randomUUID();
const owner = 'browser-owner.' + run + '@rentnest.example';
const tenant = 'browser-tenant.' + run + '@rentnest.example';
const title = 'Terrace ' + run;

async function signUp(page, email, role) {
    await page.goto('/register');
    await page.getByLabel('Full name').fill(role + ' browser test');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByLabel('Account type').selectOption(role);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('status')).toHaveText('Account created. Log in to continue.');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Log in' }).click();
}

test.afterAll(async () => {
    const pool = require('../config/db');
    try {
        await pool.execute('DELETE p FROM properties p JOIN users u ON p.owner_id = u.id WHERE u.email = ?', [owner]);
        await pool.execute('DELETE FROM users WHERE email IN (?, ?)', [owner, tenant]);
    } finally {
        await pool.end();
    }
});

test('owner publishes and edits a listing; tenant finds, saves and removes it', async ({ page, browser }) => {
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
    await page.getByRole('button', { name: 'Create listing' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();

    await page.getByRole('link', { name: 'Edit ' + title }).click();
    await page.getByLabel('Monthly rent').fill('34500');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(/34,500/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'My listings' })).toBeVisible();

    const tenantContext = await browser.newContext({ baseURL: 'http://127.0.0.1:5174' });
    try {
        const tenantPage = await tenantContext.newPage();
        await signUp(tenantPage, tenant, 'tenant');
        await expect(tenantPage.getByRole('heading', { name: 'Saved homes' })).toBeVisible();
        await tenantPage.goto('/');
        await tenantPage.getByLabel('Where are you looking?').fill(run);
        await tenantPage.getByRole('button', { name: 'Search homes' }).click();
        await expect(tenantPage.getByText('1 home available')).toBeVisible();
        await tenantPage.getByRole('link', { name: title }).click();
        await expect(tenantPage.getByRole('heading', { name: title })).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Save home' }).click();
        await expect(tenantPage.getByRole('button', { name: 'Remove from saved' })).toBeVisible();
        await tenantPage.getByRole('link', { name: 'Saved homes' }).click();
        await expect(tenantPage.getByRole('link', { name: title })).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Unsave ' + title }).click();
        await expect(tenantPage.getByText('You haven’t saved any homes yet.')).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Log out' }).click();
        await tenantPage.goto('/dashboard');
        await expect(tenantPage.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
    } finally {
        await tenantContext.close();
    }
    await page.getByRole('button', { name: 'Unpublish' }).click();
    await expect(page.getByText('Unpublished', { exact: true })).toBeVisible();
    await page.goto('/properties?q=' + run);
    await expect(page.getByText('No homes match these filters.')).toBeVisible();
});

test('mobile navigation and form controls support keyboard use and pass axe', async ({ browser }) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL: 'http://127.0.0.1:5174' });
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
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
    } finally {
        await context.close();
    }
});
