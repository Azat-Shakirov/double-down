"""Builds docs/property_table.pdf from config/property_table.csv (needs: pip install reportlab)."""
import csv, os
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors

root = os.path.join(os.path.dirname(__file__), '..')
rows = list(csv.reader(open(os.path.join(root, 'config/property_table.csv'))))[1:]
COL = {'Green': '#2e8b1e', 'Teal': '#1b8a9a', 'Purple': '#6a1b9a', 'Brown': '#7a4e12', 'Orange': '#e8742a', 'Magenta': '#b5179e', 'Red': '#a50f15', 'Yellow': '#e0a800'}
ss = getSampleStyleSheet()
data = [['Tile', 'Brand', 'State', 'Price', 'Rent', 'Set rent', 'Office cost', 'Office rent']]
for r in rows:
    data.append([r[0], r[2], r[3], '$' + r[4], '$' + r[5], '$' + r[6], '$' + r[7], '$' + r[8]])
t = Table(data, repeatRows=1, colWidths=[35, 80, 95, 50, 50, 55, 65, 70])
st = [('BACKGROUND', (0, 0), (-1, 0), colors.black), ('TEXTCOLOR', (0, 0), (-1, 0), colors.white), ('FONTSIZE', (0, 0), (-1, -1), 8.5),
      ('GRID', (0, 0), (-1, -1), 0.25, colors.grey), ('ALIGN', (3, 0), (-1, -1), 'RIGHT'), ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold')]
for i, r in enumerate(rows, 1):
    st += [('TEXTCOLOR', (1, i), (1, i), colors.HexColor(COL[r[1]])), ('FONTNAME', (1, i), (1, i), 'Helvetica-Bold')]
t.setStyle(TableStyle(st))
cls = [['', 'Poor', 'Middle', 'Rich'], ['Start cash', '$650', '$1,200', '$1,250'], ['Lap bonus', '$300', '$180', '$170'],
       ['Tax per rent paid', '$0', '$10', '$20'], ['Strikes to lose government', '2', '3', '2']]
t2 = Table(cls, colWidths=[170, 90, 90, 90])
t2.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), colors.black), ('TEXTCOLOR', (0, 0), (-1, 0), colors.white), ('GRID', (0, 0), (-1, -1), 0.25, colors.grey), ('FONTSIZE', (0, 0), (-1, -1), 9)]))
els = [Paragraph('Double Down: property cards', ss['Title']),
       Paragraph('Each colour set is one brand in one US region, and the brand logo colour matches the tile colour: Starbucks (green), Walmart (teal), FedEx (purple), UPS (brown), Home Depot (orange), T-Mobile (magenta), Coca-Cola (red), McDonald\'s (yellow). Every state appears once. '
                 'Rent doubles when one player owns the full set with no office. An office needs the full set; one office per property. Fact tiles ($200 each): rent $75 / $150 / $300 / $600 for 1 / 2 / 3 / 4 owned. '
                 'Income Tax: 10% of cash (top row) and $75 (left column). Selling an office returns half its cost; selling a property to the bank returns half its price.', ss['BodyText']),
       Spacer(1, 8), t, Spacer(1, 12), Paragraph('Classes (three-class candidate, rent-only tax, 30 rounds)', ss['Heading2']), t2]
os.makedirs(os.path.join(root, 'docs'), exist_ok=True)
SimpleDocTemplate(os.path.join(root, 'docs/property_table.pdf'), pagesize=letter, leftMargin=40, rightMargin=40, topMargin=36, bottomMargin=36).build(els)
print('wrote docs/property_table.pdf')
