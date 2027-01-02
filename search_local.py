try:
    from duckduckgo_search import DDGS
except ImportError:
    DDGS = None

def search_web(query: str, max_results: int = 3) -> str:
    """
    ค้นหาข้อมูลสดจากเว็บด้วย DuckDuckGo โดยไม่ต้องใช้ API Key
    """
    if DDGS is None:
        return "ระบบค้นหาเว็บยังไม่ได้ติดตั้งไลบรารี duckduckgo-search"
    
    try:
        results = []
        with DDGS() as ddgs:
            for r in ddgs.text(query, max_results=max_results):
                title = r.get("title", "")
                body = r.get("body", "")
                href = r.get("href", "")
                results.append(f"- [{title}]({href}): {body}")
        
        if not results:
            return "ไม่พบผลลัพธ์การค้นหาจากเว็บ"
        
        return "\n".join(results)
    except Exception as e:
        return f"เกิดข้อผิดพลาดในการค้นหาเว็บ: {str(e)}"

if __name__ == "__main__":
    print(search_web("ข่าวสารล่าสุด"))
