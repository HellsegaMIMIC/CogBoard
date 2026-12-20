"""Offline source/anchor checks and independent calculations, not a proof checker."""
from argparse import ArgumentParser
from fractions import Fraction as F
from pathlib import Path
from math import sqrt, log2, ceil, isclose
from hashlib import sha256, sha1
from subprocess import run
import csv
import json
import re
import sys
import unicodedata

PAPER = Path(__file__).resolve().parent
BOARD = PAPER.parent
APP = BOARD / 'app'
PIN = 'd8a83e95f2784780115951f4e26343f0de305676'
UPSTREAM = {
    'LICENSE': ('c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4', '261eeb9e9f8b2b4b0d119366dda99c6fd7d35c64'),
    'README.md': ('3e95fb82f437723125e893378b173de171e08437e52f779b3a8f3687b114848f', 'eb8f8bab8b4d80b6169caa324271ba1ae3c5320d'),
    'build/main.tex': ('e2535996d9b9d318fd527f56fff8e0480a20027220c37a196bc02f98a44dee23', '0a77d073455e0aad605714aed0fc009598b633a6'),
    'paper.pdf': ('532b755b3da3966c6bcca40d8fc0ecbace19c87170c0ee0eb41456185f763a68', 'cb65493f4f15f8bfd72137a14c37a96dae2e2c3e')
}
ANCHORS = {1: 'December 9, 2026', 2: 'Theorem 1.1 (', 3: 'Corollary 1.2 (',
           4: 'the field trace', 5: 'Contents', 6: 'Theorem 2.1 (',
           7: 'Integrating the cut bounds', 10: 'Theorem 4.2 (', 16: 'Theorem 5.8 (',
           27: 'Theorem 8.1 (', 33: '8.4. The two-error bound', 74: 'Proof of Theorem 1.1.',
           79: 'Theorem 16.4 (', 81: 'Theorem 16.5 (', 82: 'Theorem 16.7 ('}


def require(truth, what):
    if not truth:
        raise ValueError(what)


def sources(deep):
    files = {}
    for name, expected in UPSTREAM.items():
        data = (PAPER / name).read_bytes()
        oid = sha1(b'blob %d\0' % len(data) + data).hexdigest()
        digest = sha256(data).hexdigest()
        require((digest, oid) == expected, f'Source differs: {name}')
        files[name] = {'bytes': len(data), 'sha256': digest, 'gitBlob': oid}
    index = PAPER / 'paper-map.tsv'
    map_sha = sha256(index.read_bytes()).hexdigest()
    require(map_sha == '84ccafd937289661e909c7d2962f96baefc4337f9c9e135976a5ac9f195909c9', 'Input map changed')
    tex = (PAPER / 'build/main.tex').read_text(encoding='utf-8').splitlines()
    with index.open(encoding='utf-8-sig', newline='') as fin:
        rows = list(csv.DictReader(fin, delimiter='\t'))
    require(len(rows) == 46, 'Input map row count')
    for row in rows:
        line = int(row['source_line'])
        fragment = '\\' + row['kind'] + '{' + row['title_or_label'] + '}'
        require(line > 0 and fragment in tex[line-1], f'Wrong anchor L{line}: {fragment}')
    md = (BOARD / 'PAPER-SOURCES.md').read_text(encoding='utf-8')
    notes = json.loads((APP / 'public/courses/atg/paper-notes.json').read_text(encoding='utf-8'))
    require(PIN in md, 'Missing version pin')
    require(notes['text'].strip() == re.sub(r'^#{1,3} ', '', md, flags=re.M).strip(), 'In-app reader out of sync')
    require([p['page'] for p in notes['pages']] == list(ANCHORS), 'Page list mismatch')
    section_pages = [1,6,7,9,12,18,22,26,34,38,50,53,57,65,69,75,85,92,97]
    html_map = (PAPER / 'map.html').read_text(encoding='utf-8')
    require(html_map == (APP / 'public/courses/atg/paper-map.html').read_text(encoding='utf-8'), 'Map out of sync')
    hrefs = {int(n) for n in re.findall(r'href="paper\.pdf#page=(\d+)"',html_map)}
    require(set(section_pages).issubset(hrefs), 'Map chapter links missing')
    results = {'repo': 'openai/math', 'commit': PIN, 'sources': files, 'inputMapSHA256': map_sha,
               'verifiedTexEntries': len(rows), 'distinctTexLines': len(set(x['source_line'] for x in rows)),
               'inAppGuideMatches': True, 'pdfTextVerification': 'not requested (use --pdf)'}
    if deep:
        pdf = run(['pdftotext', '-layout', '-enc', 'UTF-8', str(PAPER / 'paper.pdf'), '-'],
                  check=True, stdout=-1, timeout=60).stdout.decode('utf-8')
        pages = pdf.rstrip().split('\f')
        require(len(pages) == 104, f'Expected 104 pages, got {len(pages)}')
        for n, term in ANCHORS.items():
            # Poppler versions can differ in their treatment of fi ligatures.
            content = ' '.join(pages[n-1].replace('ﬁ', 'fi').split())
            require(term in content, f'Wrong PDF anchor p.{n}: {term}')
        def key(text):
            return re.sub('[^a-z]', '', unicodedata.normalize('NFKC', text).lower())
        sections = [row['title_or_label'] for row in rows if row['kind']=='section']
        require(len(section_pages) == len(sections), 'Section count')
        for page, title in zip(section_pages, sections):
            require(key(title) in key(pages[page-1]), f'Section not on p.{page}: {title}')
        require(hrefs.issubset(set(section_pages) | set(ANCHORS) | {8,103}), 'Unexpected page')
        require('Proposition 3.1 (' in pages[7] and 'References' in pages[102], 'Proposition 3.1 and references')
        results['pdfTextVerification'] = {'pageCount': len(pages), 'anchors': ANCHORS,
                                         'mapSections': dict(zip(section_pages, sections))}
    return results


def check_examples():
    # Y = I₂; G and L are supported on the first diagonal entry throughout.
    all_cases = []
    for g, l, b, q in ((256, F(1,4), 2, 8), (255, F(1,4), 2, 8),
                        (256, F(1,2), 2, 8), (0, F(0), 0, 1)):
        z = 1-g-l
        eps2 = l*l/2
        grid_z = (2**b*z).denominator == 1
        grid_g = F(g, 2**q).denominator == 1
        t = log2(1+3*sqrt(eps2))+b/(b+q)
        plane = rank = None
        if grid_z and grid_g and t < 1:
            plane = 1 - (2*t+log2(3))/(1-t)
        if grid_z and grid_g and eps2 < 1:
            rank = float(2*(1-eps2))*(q-log2(1+sqrt(eps2/(1-eps2))))/(q+b)
        r = 1+int(z!=0)
        require(z+g+l == 1 and (rank is None or ceil(rank) <= r), 'Inconsistent decomposition or rank bound')
        all_cases.append({'G00': g, 'L00': str(l), 'b': b, 'q': q, 'Z00': str(z),
                          'epsilonSquared': str(eps2), 'gridZ': grid_z, 'gridG': grid_g,
                          'alphaPlusBeta': t, 'planeLowerBound': plane, 'cutRankLowerBound': rank,
                          'actualCutRank': r})
    good, bad_g, bad_t, exact = all_cases
    require(good['Z00'] == '-1021/4' and isclose(good['planeLowerBound'], -16.25772328964195), 'Theorem 1.1 example')
    require(good['epsilonSquared'] == '1/32' and isclose(good['cutRankLowerBound'], 1.5038285589104083), 'Theorem 2.1 example')
    require(not bad_g['gridG'] and bad_g['planeLowerBound'] is None and bad_g['cutRankLowerBound'] is None, 'G condition')
    require(bad_t['alphaPlusBeta'] > 1 and bad_t['planeLowerBound'] is None and bad_t['cutRankLowerBound'] is not None, 'Different t gates')
    require(exact['cutRankLowerBound'] == 2 and exact['planeLowerBound'] < 0, 'Exact rank vs nonsharp planar estimate')
    det = F(3,4)
    lower_if_rank_le_one = 2**(good['q']-good['b'])
    upper = (1+sqrt(F(1,32)))**2
    require(0 < det <= upper < lower_if_rank_le_one, 'Minor argument')
    rates = {n: [log2(n*n)/n, log2(2**n)/n] for n in (16,1024)}
    require(rates[16] == [0.5,1] and rates[1024] == [20/1024,1], 'Growth examples')
    require(2*log2(3)>3 and F(8,3)/8 != int(F(8,3)/8), 'Counterexamples')
    # In basis {1, sqrt(2)}, multiplication by a + b sqrt(2) has columns (a,b),(2b,a).
    def trace(a, b):
        m = [[a, 2*b], [b,a]]
        return m[0][0] + m[1][1]
    traces = [str(trace(1,1)), str(trace(F(1,3),0))]
    require(traces == ['2','2/3'], 'Trace over Q(sqrt(2))')
    # Check L310–334 without rank heuristics. Every row has nonempty
    # support disjoint from the other rows, a certificate of full row rank.
    d = 32
    Y = [(j,j,j) for j in range(d)]
    U = [(0,j,j) for j in range(1,d)] + [(j,0,j) for j in range(1,d)] + [(j,j,0) for j in range(1,d)]
    ranks = {}
    for name, support in [('Y',Y), ('U',U)]:
        ranks[name] = []
        for split in range(3):
            rows = [set() for _ in range(d)]
            for point in support:
                rows[point[split]].add(point[:split]+point[split+1:])
            require(all(rows) and len(set.union(*rows))==sum(map(len,rows)), 'Row supports must be disjoint')
            ranks[name].append(len(rows))
    y = 1.5*log2(d)
    u_upper = log2(d-1)+1.5*log2(3)
    require(y>u_upper, 'Strict gap from upper estimate')
    return {'sameCutRanks':ranks, 'spectralY': y, 'spectralUUpperOnly': u_upper,
            'decompositions': all_cases, 'detB': str(det), 'minorUpper': upper,
            'minorLowerIfRankZAtMostOne': lower_if_rank_le_one, 'growthSamplesNotLimits': rates,
            'integratedCutsAtTwo': 2*log2(3), 'quadraticTraces': traces}


if __name__ == '__main__':
    cli = ArgumentParser(description=__doc__)
    cli.add_argument('--pdf', action='store_true', help='also check 15 PDF anchors with pdftotext (Poppler)')
    args = cli.parse_args()
    result = {'python': sys.version.split()[0], 'sourceCheck': sources(args.pdf), 'teachingExampleCheck': check_examples(),
              'scope': 'Offline source/locator integrity and independent example computations only; not formal proof verification or application acceptance.'}
    print(json.dumps(result, indent=2, allow_nan=False))
