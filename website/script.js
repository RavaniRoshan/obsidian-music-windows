// Obsidian Music for Windows website — small progressive enhancements
(function () {
  const navToggle = document.getElementById('nav-toggle')
  const navLinks = document.getElementById('nav-links')
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', () => navLinks.classList.toggle('open'))
    navLinks.addEventListener('click', (e) => {
      if (e.target && e.target.tagName === 'A') navLinks.classList.remove('open')
    })
  }

  // Lightbox for the screenshot gallery
  const dialog = document.getElementById('lightbox')
  const lightboxImg = document.getElementById('lightbox-img')
  const closeBtn = document.getElementById('lightbox-close')
  if (dialog && lightboxImg && typeof dialog.showModal === 'function') {
    document.querySelectorAll('.shot img').forEach((img) => {
      img.addEventListener('click', () => {
        lightboxImg.src = img.src
        lightboxImg.alt = img.alt
        dialog.showModal()
      })
    })
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close()
    })
    if (closeBtn) closeBtn.addEventListener('click', () => dialog.close())
  }

  // Reveal-on-scroll for sections (respects prefers-reduced-motion)
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!prefersReduced && 'IntersectionObserver' in window) {
    const targets = document.querySelectorAll('.feature, .shot, .download-card, .stat')
    targets.forEach((el) => {
      el.style.opacity = '0'
      el.style.transform = 'translateY(12px)'
      el.style.transition = 'opacity 420ms cubic-bezier(0.22, 1, 0.36, 1), transform 420ms cubic-bezier(0.22, 1, 0.36, 1)'
    })
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.style.opacity = '1'
            entry.target.style.transform = 'translateY(0)'
            observer.unobserve(entry.target)
          }
        })
      },
      { rootMargin: '40px 0px -40px 0px', threshold: 0.05 }
    )
    targets.forEach((el) => observer.observe(el))
  }
})()
