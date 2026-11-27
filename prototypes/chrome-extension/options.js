document.getElementById('pair').onclick = async () => {
  const button = document.getElementById('pair'), notice = document.getElementById('notice'); button.disabled = true;
  try { const result = await chrome.runtime.sendMessage({ type: 'pair', code: document.getElementById('code').value });
    if (result?.error) throw Error(result.error); document.getElementById('code').value = ''; notice.textContent = 'Đã ghép. Mở trang chương HTTP(S), bấm biểu tượng Inkport.';
  } catch (e) { notice.textContent = e.message + ' Hãy kiểm tra backend và tạo mã mới.'; } finally { button.disabled = false; }
};
