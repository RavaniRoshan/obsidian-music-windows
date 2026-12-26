// The static page works without JavaScript. Enhance the menu and image links when available.
const navToggle = document.getElementById('nav-toggle')
const navLinks = document.getElementById('nav-links')
navToggle.hidden = false

function setMenuOpen(open) {
  navLinks.classList.toggle('open', open)
  navToggle.setAttribute('aria-expanded', String(open))
}

navToggle.addEventListener('click', () => {
  setMenuOpen(navToggle.getAttribute('aria-expanded') !== 'true')
})
navLinks.addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenuOpen(false)
})
document.querySelector('.nav').addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && navToggle.getAttribute('aria-expanded') === 'true') {
    setMenuOpen(false)
    navToggle.focus()
  }
})
window.matchMedia('(max-width: 900px)').addEventListener('change', () => setMenuOpen(false))

const dialog = document.getElementById('lightbox')
const lightboxImage = document.getElementById('lightbox-img')
const closeButton = document.getElementById('lightbox-close')

if (typeof dialog.showModal === 'function') {
  document.querySelectorAll('.screenshot-link').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      lightboxImage.src = link.href
      lightboxImage.alt = link.querySelector('img').alt
      dialog.showModal()
    })
  })
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close()
  })
  closeButton.addEventListener('click', () => dialog.close())
}

const previews = {
  player: { name: 'Full player', alt: 'Obsidian Music full player with synced lyrics' },
  discover: { name: 'Discovery feed', alt: 'Obsidian Music Discover page with recommended tracks' },
  equalizer: { name: '15-band equalizer', alt: 'Obsidian Music equalizer with frequency bands and presets' }
}
const previewLink = document.querySelector('.hero-shot')
const previewImage = previewLink.querySelector('img')
const previewName = document.getElementById('preview-name')
const controls = document.querySelector('.preview-controls')
const previewButtons = [...controls.querySelectorAll('button')]

controls.hidden = false
previewImage.addEventListener('animationend', () => previewImage.classList.remove('is-changing'))
previewButtons.forEach((button) => {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return

    const key = button.dataset.preview
    const { name, alt } = previews[key]
    const file = `assets/screenshots/${key}`
    previewLink.href = `${file}.png`
    previewLink.setAttribute('aria-label', `Enlarge ${name.toLowerCase()} screenshot`)
    previewImage.srcset = `${file}-800.webp 800w, ${file}-1603.webp 1603w`
    previewImage.src = previewLink.href
    previewImage.alt = alt
    previewName.textContent = name
    previewButtons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)))
    previewImage.classList.add('is-changing')
  })
})
