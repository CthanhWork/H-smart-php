import { useState } from "react"
import { X } from "lucide-react"

const TopBanner = ({ onSignUp }: { onSignUp: () => void }) => {
  const [visible, setVisible] = useState(true)
  if (!visible) return null
  return (
    <div className="bg-black text-white text-center py-2 px-2 sm:px-4 xl:px-0">
      <div className="relative mx-auto max-w-frame sm:px-10">
        <p className="px-8 text-xs sm:px-0 sm:text-sm">
          Tìm món đồ cần mua hoặc đăng bán món đồ bạn không còn dùng.{" "}
          <button type="button" onClick={onSignUp} className="underline font-medium">
            Tạo tài khoản
          </button>
        </p>
        <button
          type="button"
          aria-label="Đóng thông báo"
          onClick={() => setVisible(false)}
          className="absolute right-0 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  )
}

export default TopBanner
