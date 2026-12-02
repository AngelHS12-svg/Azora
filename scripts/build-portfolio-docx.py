"""Maqueta institucional. Fondo, datos de portada y capturas viven fuera de Git."""
from pathlib import Path
import json,re,copy
from html.parser import HTMLParser
from docx import Document
from docx.shared import Inches,Pt,RGBColor
from docx.enum.section import WD_SECTION_START
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE as RT

ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'artifacts/documentos'
OUT=ROOT/'output/docx/Portafolio_Azora_UT_Oriental.docx'
OUT.parent.mkdir(parents=True,exist_ok=True)
model=json.loads((DATA/'portfolio-content.json').read_text('utf-8'))
cover=json.loads((DATA/'portada.json').read_text('utf-8'))
doc=Document()

def font(run,size=11):
    run.font.name='Arial';run.font.size=Pt(size);run.bold=False;run.italic=False;run.font.color.rgb=RGBColor(0,0,0)
    rp=run._r.get_or_add_rPr();rf=rp.find(qn('w:rFonts'))
    if rf is None:rf=OxmlElement('w:rFonts');rp.insert(0,rf)
    for tag in ['ascii','hAnsi','eastAsia','cs']:rf.set(qn('w:'+tag),'Arial')
    for k in ['asciiTheme','hAnsiTheme','eastAsiaTheme','cstheme']:
        rf.attrib.pop(qn('w:'+k),None)

for name,size in [('Normal',11),('Title',16),('Heading 1',16),('Heading 2',14),('Heading 3',14),('Caption',11),('Header',11),('Footer',11)]:
    s=doc.styles[name];s.font.name='Arial';s.font.size=Pt(size);s.font.bold=False;s.font.italic=False;s.font.color.rgb=RGBColor(0,0,0)
    s.paragraph_format.line_spacing=2;s.paragraph_format.space_before=Pt(0);s.paragraph_format.space_after=Pt(0)
    if name.startswith('Heading') or name=='Title':s.paragraph_format.space_after=Pt(22);s.paragraph_format.keep_with_next=True
for name in ['IndexHeading','TOC 1','TOC 2','TOC 3','Table of Figures']:
    if name not in doc.styles:doc.styles.add_style(name,1)
    s=doc.styles[name];s.font.name='Arial';s.font.size=Pt(16 if name=='IndexHeading' else 11);s.font.bold=False;s.font.color.rgb=RGBColor(0,0,0);s.paragraph_format.line_spacing=2
    s.paragraph_format.space_after=Pt(22 if name=='IndexHeading' else 0)

def setup_section(s):
    s.page_width=Inches(8.5);s.page_height=Inches(11)
    s.top_margin=Inches(1.23);s.bottom_margin=Inches(.8);s.left_margin=Inches(1);s.right_margin=Inches(1)
    s.header_distance=Inches(0);s.footer_distance=Inches(.35)

def background(section):
    hp=section.header.paragraphs[0];hp.paragraph_format.space_after=Pt(0);hp.paragraph_format.line_spacing=1
    shape=hp.add_run().add_picture(str(DATA/'fondo-uto.png'),width=Inches(8.5),height=Inches(11))
    inline=shape._inline
    anchor=OxmlElement('wp:anchor')
    for k,v in [('distT','0'),('distB','0'),('distL','0'),('distR','0'),('simplePos','0'),('relativeHeight','0'),('behindDoc','1'),('locked','0'),('layoutInCell','1'),('allowOverlap','1')]:anchor.set(k,v)
    pos=OxmlElement('wp:simplePos');pos.set('x','0');pos.set('y','0');anchor.append(pos)
    for tag in ['positionH','positionV']:
        pos=OxmlElement('wp:'+tag);pos.set('relativeFrom','page');off=OxmlElement('wp:posOffset');off.text='0';pos.append(off);anchor.append(pos)
    anchor.append(copy.deepcopy(inline.find(qn('wp:extent'))))
    effect=OxmlElement('wp:effectExtent')
    for k in ['l','t','r','b']:effect.set(k,'0')
    anchor.append(effect);anchor.append(OxmlElement('wp:wrapNone'))
    for tag in ['wp:docPr','wp:cNvGraphicFramePr','a:graphic']:
        el=inline.find(qn(tag))
        if el is not None:anchor.append(copy.deepcopy(el))
    inline.getparent().replace(inline,anchor)

def field(p,instruction,display=''):
    r=p.add_run();font(r)
    start=OxmlElement('w:fldChar');start.set(qn('w:fldCharType'),'begin');r._r.append(start)
    inst=OxmlElement('w:instrText');inst.set(qn('xml:space'),'preserve');inst.text=' '+instruction+' ';p.add_run()._r.append(inst)
    sep=OxmlElement('w:fldChar');sep.set(qn('w:fldCharType'),'separate');p.add_run()._r.append(sep)
    if display:font(p.add_run(display))
    end=OxmlElement('w:fldChar');end.set(qn('w:fldCharType'),'end');p.add_run()._r.append(end)

def numbering(section,kind):
    section.footer.is_linked_to_previous=False
    p=section.footer.paragraphs[0];p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.line_spacing=1;field(p,'PAGE','1')
    num=OxmlElement('w:pgNumType');num.set(qn('w:fmt'),kind);num.set(qn('w:start'),'1');section._sectPr.append(num)

class Inline(HTMLParser):
    def __init__(self,p):super().__init__(convert_charrefs=True);self.p=p;self.url=None
    def handle_starttag(self,tag,attrs):
        if tag=='br':font(self.p.add_run('\n'))
        if tag=='link':self.url=dict(attrs).get('href')
    def handle_endtag(self,tag):
        if tag=='link':self.url=None
    def handle_data(self,text):
        text=text.replace('El propietario confirmó','Confirmé').replace('el propietario confirmó','confirmé')
        if not self.url:font(self.p.add_run(text));return
        link=OxmlElement('w:hyperlink');link.set(qn('r:id'),self.p.part.relate_to(self.url,RT.HYPERLINK,is_external=True))
        r=OxmlElement('w:r');rp=OxmlElement('w:rPr');rf=OxmlElement('w:rFonts')
        rf.set(qn('w:ascii'),'Arial');rf.set(qn('w:hAnsi'),'Arial');rp.append(rf)
        size=OxmlElement('w:sz');size.set(qn('w:val'),'22');rp.append(size)
        u=OxmlElement('w:u');u.set(qn('w:val'),'single');rp.append(u)
        r.append(rp);t=OxmlElement('w:t');t.text=text;r.append(t);link.append(r);self.p._p.append(link)

body_count=0
def paragraph(html,style='Normal',indent=True):
    global body_count
    p=doc.add_paragraph(style=style);p.paragraph_format.widow_control=True
    if style=='Normal' and indent:
        p.paragraph_format.first_line_indent=Inches(.5) if body_count else Inches(0);body_count+=1
    else:p.paragraph_format.first_line_indent=Inches(0)
    Inline(p).feed(str(html))
    return p
def heading(text,level=1):
    global body_count
    p=paragraph(text,'Heading '+str(level),False)
    for r in p.runs:font(r,16 if level==1 else 14)
    body_count=0;return p

setup_section(doc.sections[0]);background(doc.sections[0])
# Portada: las posiciones conservan el ritmo vertical del ejemplo proporcionado.
for text,size,after in [
    (cover['titulo'],16,34),
    (cover['materia'],14,42),
    ('ESTUDIANTE\n'+cover['estudiante'],11,24),
    ('GRADO\n'+cover['grado'],11,24),
    ('MATRÍCULA\n'+cover['matricula'],11,24),
    ('DOCENTE\n'+cover['docente'],11,40),
]:
    p=doc.add_paragraph();p.alignment=WD_ALIGN_PARAGRAPH.CENTER;p.paragraph_format.space_after=Pt(after);p.paragraph_format.line_spacing=2
    for i,line in enumerate(text.split('\n')):
        r=p.add_run(('\n' if i else '')+line);font(r,size)
date_p=doc.sections[0].footer.paragraphs[0];date_p.alignment=WD_ALIGN_PARAGRAPH.RIGHT
font(date_p.add_run(cover['lugar_fecha']))

prelim=doc.add_section(WD_SECTION_START.NEW_PAGE);setup_section(prelim);numbering(prelim,'lowerRoman')
for i,(title,instruction) in enumerate([
    ('Índice general','TOC \\o "1-3" \\h \\z \\u'),
    ('Índice de figuras','TOC \\h \\z \\c "Figura"'),
    ('Índice de tablas','TOC \\h \\z \\c "Tabla"'),
]):
    if i:doc.add_page_break()
    p=paragraph(title,'IndexHeading',False)
    for r in p.runs:font(r,16)
    p=doc.add_paragraph();field(p,instruction,'Actualizar índice')

main=doc.add_section(WD_SECTION_START.NEW_PAGE);setup_section(main);numbering(main,'decimal')
heading('Introducción')
paragraph('Desarrollé Azora para reunir la agenda, los expedientes y los cobros de una consulta independiente. El propósito es que la atención no dependa de tener varias hojas o aplicaciones abiertas, y que una pérdida temporal de Internet no impida consultar la información guardada en el dispositivo.')
paragraph('Este portafolio presenta la primera versión web publicada, las decisiones de arquitectura, las medidas de protección de datos y las pruebas realizadas. Incluye la instalación local, la configuración de producción y una guía de uso. Las capturas utilizan una consulta ficticia; las pruebas en el teléfono se identifican como comprobaciones manuales.')
paragraph('Aplicación: <link href="https://azora-blush.vercel.app">https://azora-blush.vercel.app</link>. Repositorio: <link href="https://github.com/AngelHS12-svg/Azora">github.com/AngelHS12-svg/Azora</link>.')

# Se omite la portada ejecutiva anterior; se conserva el contenido técnico.
model=model[next(i for i,x in enumerate(model) if x['type']=='break')+1:]
# La conclusión precede a las referencias en la versión académica.
ref_start=next(i for i,x in enumerate(model) if x.get('kind')=='over' and x.get('text','').startswith('REFERENCIAS'))
reference=model[ref_start:]
conclusion_start=next(i for i,x in enumerate(reference) if x.get('text')=='Conclusión')
conclusion=reference[conclusion_start+1:]
reference=reference[:conclusion_start]
model=model[:ref_start]
groups={'01':'Análisis, definición y entorno','02':'Arquitectura, interfaz y datos','03':'Seguridad y aseguramiento de calidad','04':'Despliegue y manuales'}
current_group=None;table_count=0;figure_count=0;context=''
table_titles=['Comparación de alternativas para Azora','Herramientas y configuración del entorno','Decisiones de interfaz','Modelo de datos clínicos y operativos','Controles de seguridad y límites','Resultados de pruebas','Resultados de Lighthouse','Comandos de instalación y verificación','Variables de entorno de producción','Alcance disponible y funciones pendientes']
figure_titles={'azora-jornada-escritorio.jpg':'Jornada con datos ficticios y sincronización en la nube','azora-acceso-escritorio.jpg':'Pantalla de acceso a Azora','azora-expediente.jpg':'Expediente de una paciente ficticia','azora-comprobante.jpg':'Comprobante de un abono ficticio y saldo resultante'}
def caption(kind,n,title):
    p=doc.add_paragraph(style='Caption');p.paragraph_format.keep_with_next=True
    font(p.add_run(kind+' '));field(p,'SEQ '+kind+' \\* ARABIC',str(n));font(p.add_run('. '+title))
    return p
def add_picture(path,title):
    global figure_count
    figure_count+=1;caption('Figura',figure_count,title)
    p=doc.add_paragraph();p.paragraph_format.first_line_indent=Inches(0);p.paragraph_format.space_after=Pt(11)
    p.add_run().add_picture(str(path),width=Inches(6.5));return p

for item in model:
    kind=item['type']
    if kind=='break':continue
    if kind=='paragraph':
        text=item['text'];pk=item['kind']
        if pk=='over':
            group=text[:2]
            if group in groups and group!=current_group:
                doc.add_page_break();heading(groups[group]);current_group=group
            continue
        if pk=='title':context=text;heading(text,2);continue
        if pk=='subtitle':heading(text,3);continue
        paragraph(text)
    elif kind=='code':
        for line in item['text'].splitlines():paragraph(line,indent=False)
    elif kind=='image':add_picture(ROOT/'artifacts/screenshots'/item['name'],figure_titles[item['name']])
    elif kind=='diagram':add_picture(DATA/'arquitectura.png','Arquitectura del cliente, API, almacenamiento y notificaciones')
    elif kind=='table':
        table_count+=1;caption('Tabla',table_count,table_titles[table_count-1])
        headers=item['headers'];rows=item['rows'];t=doc.add_table(rows=1,cols=len(headers));t.autofit=False
        for cell,width in zip(t.rows[0].cells,[6.5/len(headers)]*len(headers)):cell.width=Inches(width)
        for cell,text in zip(t.rows[0].cells,headers):Inline(cell.paragraphs[0]).feed(str(text))
        repeat=OxmlElement('w:tblHeader');t.rows[0]._tr.get_or_add_trPr().append(repeat)
        for row in rows:
            cells=t.add_row().cells
            for c,text in zip(cells,row):Inline(c.paragraphs[0]).feed(str(text))
        for row in t.rows:
            no_split=OxmlElement('w:cantSplit');row._tr.get_or_add_trPr().append(no_split)
            for cell in row.cells:
                for p in cell.paragraphs:p.paragraph_format.line_spacing=2;p.paragraph_format.first_line_indent=Inches(0);p.paragraph_format.space_after=Pt(0)
        for cell in t.rows[0].cells:
            for p in cell.paragraphs:p.paragraph_format.keep_with_next=True
        pr=t._tbl.tblPr;borders=OxmlElement('w:tblBorders')
        for edge in ['top','left','bottom','right','insideH','insideV']:
            b=OxmlElement('w:'+edge);b.set(qn('w:val'),'single');b.set(qn('w:sz'),'4');b.set(qn('w:color'),'B7B7B7');borders.append(b)
        pr.append(borders);doc.add_paragraph()

doc.add_page_break();heading('Conclusión')
for item in conclusion:
    if item['type']=='paragraph' and 'Evidencia original:' not in item['text']:paragraph(item['text'])
doc.add_page_break();heading('Referencias')
for item in reference:
    if item['type']=='paragraph' and item['kind'] not in ['over','title']:
        if item['text'].startswith('Documentación primaria'):continue
        text=item['text']
        link=re.search(r'<link href="([^"]+)"',text)
        if link:
            title=re.sub('<[^>]+>','',text.split('<br/>')[0])
            text='<link href="'+link.group(1)+'">'+title+'</link>'
        paragraph(text,indent=False)

# Idioma, actualización de campos y metadatos sin datos personales añadidos.
settings=doc.settings.element
update=OxmlElement('w:updateFields');update.set(qn('w:val'),'true');settings.append(update)
lang=doc.styles['Normal'].element.get_or_add_rPr();el=OxmlElement('w:lang');el.set(qn('w:val'),'es-MX');lang.append(el)
doc.core_properties.title='Azora: Portafolio de ingeniería y despliegue'
doc.core_properties.author=cover['estudiante'];doc.core_properties.subject=cover['materia']
doc.core_properties.comments=''
doc.save(OUT)
print(json.dumps({'docx':str(OUT),'figures':figure_count,'tables':table_count,'sections':len(doc.sections)},ensure_ascii=False))
