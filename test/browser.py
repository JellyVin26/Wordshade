"""Run against an already-started Wordshade server; requires Python Playwright + Edge."""
import sys
from playwright.sync_api import sync_playwright, expect

url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:3000'
# The other player's page only learns of moves via a 1s poll; give slow machines and live deploys headroom.
expect.set_options(timeout=15000)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    errors = []
    def page(width=1200, address=url):
        p = browser.new_page(viewport={'width': width, 'height': 820})
        p.on('pageerror', lambda error: errors.append(str(error)))
        p.logs = []
        p.on('console', lambda m: p.logs.append(m.type + ':' + m.text) if m.type == 'error' else None)
        p.goto(address)
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
        return p
    def btn(p, name):
        p.bring_to_front()
        return p.get_by_role('button', name=name, exact=True)
    def wait_heading(p, name, timeout=8000):
        p.bring_to_front()
        expect(p.get_by_role('heading', name=name)).to_be_visible(timeout=timeout)
    def state(p):
        return p.evaluate("async()=>{const s=JSON.parse(sessionStorage.wordshade);const r=await fetch('/api',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...s,type:'state'})});return await r.json();}")
    def clue(p):
        btn(p, 'Use a game clue').click()
    def guess(p, answer):
        p.get_by_label('Your answer').fill(answer)
        p.get_by_label('Your answer').press('Enter')
    def choose(p):
        options = state(p)['game']['options']
        assert len(set(options)) == 3
        btn(p, options[0]).click()
        expect(p.get_by_label('Your clue, one word')).to_be_visible()
        return options[0]

    a = page()
    btn(a, 'Create room').click()
    expect(btn(a, 'Start match')).to_be_disabled()
    invite = a.get_by_role('link', name='Share this invite link').get_attribute('href')
    b = page(390, url + invite)
    btn(b, 'Join room').click()
    expect(b.get_by_role('heading', name='Room ' + invite.split('=')[1])).to_be_visible()
    wait_heading(a, 'Room ' + invite.split('=')[1])
    c = page(address=url + invite)
    btn(c, 'Join room').click()
    expect(c.get_by_role('alert')).to_have_text('That room is full.')
    c.close()
    wait_heading(a, 'Room ' + invite.split('=')[1])
    a.bring_to_front()
    expect(btn(a, 'Start match')).to_be_enabled()
    btn(a, 'Start match').click()
    wait_heading(a, 'Round 1 of 4')
    wait_heading(b, 'Round 1 of 4')
    seen = set()
    for index in range(4):
        giver = state(a)['game']['giver']
        g, q = (a, b) if giver == 0 else (b, a)
        expect(g.get_by_text('Choose the secret word.', exact=False)).to_be_visible()
        assert 'options' not in state(q)['game']
        answer = choose(g)
        assert answer not in seen
        seen.add(answer)
        assert 'secret' not in state(q)['game']
        if index == 0:
            q.reload()
            expect(q.get_by_text('Waiting for the next clue.')).to_be_visible()
            g.get_by_label('Your clue, one word').fill(answer)
            btn(g, 'Send clue').click()
            expect(g.get_by_role('alert')).to_have_text('That would give away the answer.')
            assert state(q)['game']['clues'] == []
            field = g.get_by_label('Your clue, one word')
            field.fill('wheell')
            btn(g, 'Send clue').click()
            correction = g.get_by_role('button', name='Did you mean “wheel”?', exact=True)
            expect(correction).to_be_visible()
            assert not q.get_by_role('button', name='Did you mean', exact=False).count()
            correction.press('Enter')
            expect(field).to_have_value('wheel')
            expect(field).to_be_focused()
            assert state(q)['game']['clues'] == []
        clue(g)
        q.bring_to_front()
        expect(q.locator('.clue')).to_have_count(1)
        expect(q.get_by_label('Your answer')).to_have_count(0)
        if index == 0:
            locked = q.evaluate("""async ([rev, value]) => {
                const s = JSON.parse(sessionStorage.wordshade);
                const r = await fetch('/api', {method:'POST', headers:{'content-type':'application/json'},
                    body: JSON.stringify({...s, type:'guess', rev, value})});
                return (await r.json()).error;
            }""", [state(q)['rev'], answer])
            assert locked == 'It is not your turn to guess.'
        for count in range(2, 11):
            clue(g)
            expect(g.locator('.clue')).to_have_count(count)
        expect(g.get_by_text('Waiting for a guess.')).to_be_visible()
        q.bring_to_front()
        expect(q.get_by_label('Your answer')).to_be_visible()
        assert q.evaluate('document.documentElement.scrollWidth <= innerWidth')
        guess(q, answer)
        expect(q.get_by_text(f'The word was {answer}.')).to_be_visible()
        btn(q, 'Match results' if index == 3 else 'Next round').click()
        if index == 3:
            expect(a.get_by_text('A draw.')).to_be_visible()
            recap = a.get_by_role('list', name='Match recap')
            expect(recap.get_by_role('listitem')).to_have_count(4)
            for word in seen:
                expect(recap).to_contain_text(word)
            expect(b.get_by_role('list', name='Match recap').get_by_role('listitem')).to_have_count(4)
            assert a.evaluate('document.documentElement.scrollWidth <= innerWidth')
        else:
            wait_heading(a, f'Round {index + 2} of 4')
            wait_heading(b, f'Round {index + 2} of 4')
    btn(a, 'Play again').click()
    expect(a.get_by_role('status')).to_have_text('Waiting for the other player.')
    b.bring_to_front()
    expect(b.get_by_role('status')).to_have_text('Waiting for the other player.')
    btn(b, 'Play again').click()
    wait_heading(b, 'Round 1 of 4')
    wait_heading(a, 'Round 1 of 4')
    assert state(a)['game']['scores'] == [0, 0]
    btn(b, 'Leave room').click()
    a.bring_to_front()
    expect(a.get_by_role('status')).to_have_text('The other player left the room.')
    print('Online: invite, third seat rejection, private state, refresh, four rounds, draw, rematch, leave')

    p = page(390)
    p.get_by_label('Mode').select_option('pass')
    btn(p, 'Start game').click()
    expect(btn(p, 'I’m ready')).to_be_focused()
    btn(p, 'I’m ready').press('Enter')
    answer = choose(p)
    field = p.get_by_label('Your clue, one word')
    field.fill('something')
    btn(p, 'Need a nudge?').press('Enter')
    expect(p.get_by_text('What does it look like?', exact=True)).to_be_visible()
    expect(field).to_have_value('something')
    expect(p.locator('.clue')).to_have_count(0)
    clue(p)
    expect(p.get_by_label('Your clue, one word')).to_be_visible()
    expect(p.get_by_label('Your answer')).to_have_count(0)
    for count in range(2, 11):
        clue(p)
        if count < 10:
            expect(p.locator('.clue')).to_have_count(count)
    expect(btn(p, 'I’m ready')).to_be_focused()
    assert answer not in p.locator('#board').inner_text()
    assert p.locator('#board button').count() == 1
    btn(p, 'I’m ready').press('Enter')
    expect(btn(p, 'Need a nudge?')).to_have_count(0)
    guess(p, answer)
    expect(p.get_by_text(f'The word was {answer}.')).to_be_visible()
    print('Pass and play: keyboard handoff, private answer, round completion')

    p = page(390)
    p.get_by_label('Mode').select_option('solo')
    btn(p, 'Start practice').click()
    expect(p.locator('.clue')).to_have_count(1)
    for count in range(2, 11):
        expect(p.get_by_label('Your answer')).to_have_count(0)
        btn(p, 'Reveal next clue').click()
        expect(p.locator('.clue')).to_have_count(count)
    expect(p.get_by_label('Your answer')).to_be_visible()
    guess(p, 'not the answer')
    expect(p.get_by_text('Not solved. No points this round.')).to_be_visible()
    answer = state(p)['game']['result']['answer']
    btn(p, 'Play again').click()
    expect(p.locator('.clue')).to_have_count(1)
    assert 'secret' not in state(p)['game']
    assert not errors, errors
    print('Solo: guessing locked below 95, one guess, result, replay. No browser exceptions.')
    browser.close()
